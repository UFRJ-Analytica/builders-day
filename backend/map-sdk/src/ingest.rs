//! `map-sdk ingest <pasta mobilidade> [saida]`: lê o GTFS e os arquivos de GPS
//! do desafio e escreve `data/bundle.json.gz`, o único arquivo de dados que o
//! servidor precisa em produção.
//!
//! Regras dos dados seguidas aqui (ver `DADOS.md` do desafio):
//! - `servico` é texto, nunca número;
//! - `trip_id` do GPS não bate com o GTFS: o traçado vem do `shape_id`;
//! - registro cujo `datetime` difere muito do `minuto_utc` (relógio errado ou
//!   reenvio) fica de fora, assim como posição fora do município.

use crate::geo;
use crate::model::*;
use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// A janela dos exemplos e do histórico usado: sábado 21/11/2026, 10h–11h30
/// no Rio (13:00–14:30 UTC).
const DIA: &str = "2026-11-21";
const T0_ISO: &str = "2026-11-21T13:00:00Z";
const JANELA_S: i64 = 90 * 60;
/// Tolerância entre o horário do veículo e o do recebimento.
const RELOGIO_MAX_S: i64 = 600;
/// Intervalo mínimo entre pontos da frota inteira.
const FROTA_PASSO_S: i64 = 45;
const BBOX: (f64, f64, f64, f64) = (-43.85, -23.12, -43.05, -22.72);

#[derive(Deserialize)]
struct Minuto {
    minuto_utc: String,
    registros: Vec<Registro>,
}

#[derive(Deserialize)]
struct Registro {
    #[serde(default, deserialize_with = "texto")]
    id_veiculo: String,
    #[serde(default, deserialize_with = "texto")]
    servico: String,
    latitude: Option<f64>,
    longitude: Option<f64>,
    velocidade: Option<f64>,
    #[serde(default, deserialize_with = "texto")]
    shape_id: String,
    #[serde(default, deserialize_with = "texto")]
    datetime: String,
}

/// Texto que pode vir `null`: vira vazio.
fn texto<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    Ok(Option::<String>::deserialize(d)?.unwrap_or_default())
}

struct Amostra {
    t: i64,
    lon: f64,
    lat: f64,
    v: Option<f64>,
}

#[derive(Default)]
struct Trilha {
    servico: String,
    pts: Vec<Amostra>,
}

pub fn run(mobilidade: &Path, saida: &Path) -> Result<()> {
    let t0 = geo::parse_iso(T0_ISO).ok_or_else(|| anyhow!("T0 inválido"))?;
    let t1 = t0 + JANELA_S;

    // 1. Linhas em destaque: as pastas de exemplo, com GPS em resolução cheia.
    let mut destaque: Vec<String> = Vec::new();
    for entry in std::fs::read_dir(mobilidade.join("exemplos"))? {
        let name = entry?.file_name().to_string_lossy().to_string();
        if let Some(s) = name.strip_prefix("linha-") {
            destaque.push(s.to_string());
        }
    }
    destaque.sort();
    eprintln!("linhas em destaque: {destaque:?}");

    let mut replay = BTreeMap::new();
    let mut chegadas = BTreeMap::new();
    let mut shapes_gps: HashMap<String, HashSet<String>> = HashMap::new();
    for s in &destaque {
        let dir = mobilidade.join("exemplos").join(format!("linha-{s}"));
        let gz = flate2::read::GzDecoder::new(File::open(dir.join("gps.jsonl.gz"))?);
        let (trilhas, shapes) = ler_gps(BufReader::new(gz), t0, t1, Some(s))?;
        shapes_gps.insert(s.clone(), shapes);
        replay.insert(s.clone(), codificar(trilhas, t0, 0));
        chegadas.insert(s.clone(), ler_chegadas(&dir.join("chegadas-observadas.csv"), t0)?);
    }

    // 2. Frota inteira, do histórico do mesmo dia (xz: descompactado pelo `xz`).
    let hist = mobilidade.join("historico").join(format!("gps-{DIA}.jsonl.xz"));
    let (frota_trilhas, _) = if hist.exists() {
        let mut child = Command::new("xz")
            .arg("-dc")
            .arg(&hist)
            .stdout(Stdio::piped())
            .spawn()
            .context("o comando `xz` é necessário para ler o histórico")?;
        let out = child.stdout.take().unwrap();
        let r = ler_gps(BufReader::new(out), t0, t1, None)?;
        child.wait()?;
        r
    } else {
        eprintln!("aviso: {} não existe; frota vazia", hist.display());
        (HashMap::new(), HashSet::new())
    };
    eprintln!("frota: {} veículos", frota_trilhas.len());
    let ind_frota = indicadores_por_servico(&frota_trilhas);
    let frota = codificar(frota_trilhas, t0, FROTA_PASSO_S);

    // 3. GTFS.
    let gtfs = Gtfs::ler(&mobilidade.join("referencias").join("gtfs_schedule.zip"), &shapes_gps)?;
    let mut linhas = gtfs.linhas;
    let mut eventos = Vec::new();
    for l in &mut linhas {
        if let Some(i) = ind_frota.get(&l.servico) {
            l.ind = i.clone();
        }
        l.destaque = destaque.contains(&l.servico);
        if let Some(ch) = chegadas.get(&l.servico) {
            intervalos(l, ch, &mut eventos);
        }
    }
    linhas.sort_by(|a, b| b.destaque.cmp(&a.destaque).then(a.servico.cmp(&b.servico)));
    eventos.sort_by_key(|e| e.t);

    let bundle = Bundle { t0, t1, dia: DIA.to_string(), linhas, replay, frota, chegadas, eventos };
    if let Some(p) = saida.parent() {
        std::fs::create_dir_all(p)?;
    }
    let mut gz = flate2::write::GzEncoder::new(File::create(saida)?, flate2::Compression::best());
    serde_json::to_writer(&mut gz, &bundle)?;
    gz.finish()?.flush()?;
    eprintln!(
        "ok: {} linhas, {} veículos na frota, {} eventos -> {} ({} kB)",
        bundle.linhas.len(),
        bundle.frota.len(),
        bundle.eventos.len(),
        saida.display(),
        std::fs::metadata(saida)?.len() / 1024
    );
    Ok(())
}

/// Lê um JSONL de GPS. Devolve as trilhas por veículo (ordenadas e sem
/// repetidos) e os `shape_id` vistos. `so_servico` restringe a uma linha.
fn ler_gps(
    reader: impl BufRead,
    t0: i64,
    t1: i64,
    so_servico: Option<&str>,
) -> Result<(HashMap<String, Trilha>, HashSet<String>)> {
    let mut trilhas: HashMap<String, Trilha> = HashMap::new();
    let mut shapes = HashSet::new();
    for line in reader.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let m: Minuto = serde_json::from_str(&line).context("linha de GPS inválida")?;
        let Some(recebido) = geo::parse_iso(&m.minuto_utc) else { continue };
        for r in m.registros {
            if so_servico.is_some_and(|s| r.servico != s) {
                continue;
            }
            let Some(t) = geo::parse_iso(&r.datetime) else { continue };
            if (t - recebido).abs() > RELOGIO_MAX_S || t < t0 || t > t1 {
                continue;
            }
            let (Some(lon), Some(lat)) = (r.longitude, r.latitude) else { continue };
            if r.id_veiculo.is_empty() || lon < BBOX.0 || lon > BBOX.2 || lat < BBOX.1 || lat > BBOX.3 {
                continue;
            }
            if !r.shape_id.is_empty() {
                shapes.insert(r.shape_id.clone());
            }
            let tr = trilhas.entry(r.id_veiculo).or_default();
            if !r.servico.is_empty() {
                tr.servico = r.servico;
            }
            tr.pts.push(Amostra { t, lon, lat, v: r.velocidade.filter(|v| (0.0..=120.0).contains(v)) });
        }
    }
    for tr in trilhas.values_mut() {
        tr.pts.sort_by_key(|p| p.t);
        tr.pts.dedup_by_key(|p| p.t);
    }
    trilhas.retain(|_, tr| tr.pts.len() >= 2);
    Ok((trilhas, shapes))
}

fn codificar(trilhas: HashMap<String, Trilha>, t0: i64, passo: i64) -> Vec<Veiculo> {
    let mut out: Vec<Veiculo> = trilhas
        .into_iter()
        .map(|(id, tr)| {
            let mut d = Vec::with_capacity(tr.pts.len() * 4);
            let (mut pt, mut px, mut py) = (0i64, 0i64, 0i64);
            let mut primeiro = true;
            let n = tr.pts.len();
            for (i, p) in tr.pts.iter().enumerate() {
                let t = p.t - t0;
                if !primeiro && i + 1 != n && t - pt < passo {
                    continue;
                }
                let x = (p.lon * 1e5).round() as i64;
                let y = (p.lat * 1e5).round() as i64;
                d.extend([(t - pt) as i32, (x - px) as i32, (y - py) as i32, p.v.map_or(-1, |v| v.round() as i32)]);
                (pt, px, py) = (t, x, y);
                primeiro = false;
            }
            Veiculo { id, s: tr.servico, d }
        })
        .collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

fn indicadores_por_servico(trilhas: &HashMap<String, Trilha>) -> HashMap<String, Indicadores> {
    #[derive(Default)]
    struct Acc {
        veiculos: u32,
        soma: f64,
        movendo: u32,
        parados: u32,
        total: u32,
    }
    let mut acc: HashMap<&str, Acc> = HashMap::new();
    for tr in trilhas.values() {
        let a = acc.entry(tr.servico.as_str()).or_default();
        a.veiculos += 1;
        for p in &tr.pts {
            if let Some(v) = p.v {
                a.total += 1;
                if v > 0.0 {
                    a.soma += v;
                    a.movendo += 1;
                } else {
                    a.parados += 1;
                }
            }
        }
    }
    acc.into_iter()
        .map(|(s, a)| {
            let ind = Indicadores {
                veiculos: a.veiculos,
                vel_media: if a.movendo > 0 { (a.soma / a.movendo as f64 * 10.0).round() / 10.0 } else { 0.0 },
                parado: if a.total > 0 { (a.parados as f64 / a.total as f64 * 1000.0).round() / 1000.0 } else { 0.0 },
                ..Default::default()
            };
            (s.to_string(), ind)
        })
        .collect()
}

fn ler_chegadas(path: &Path, t0: i64) -> Result<Vec<Chegada>> {
    let mut out = Vec::new();
    let mut rdr = csv::Reader::from_path(path)?;
    let h = Cols::new(rdr.headers()?);
    for rec in rdr.records() {
        let rec = rec?;
        let Some(t) = geo::parse_iso(h.get(&rec, "chegada_observada")) else { continue };
        out.push(Chegada {
            ponto: h.get(&rec, "stop_id").to_string(),
            t: (t - t0) as i32,
            veiculo: h.get(&rec, "id_veiculo").to_string(),
            shape_id: h.get(&rec, "shape_id").to_string(),
        });
    }
    out.sort_by_key(|c| c.t);
    Ok(out)
}

/// Intervalos no ponto com mais passagens de cada traçado: comboio é
/// intervalo menor que 2 min, buraco é maior que o dobro da mediana (a mesma
/// conta dos guias de exemplo).
fn intervalos(l: &mut Linha, chegadas: &[Chegada], eventos: &mut Vec<Evento>) {
    let mut melhor_mediana: Option<f64> = None;
    let mut maior: Option<f64> = None;
    for tr in &l.tracados {
        let mut por_ponto: HashMap<&str, Vec<i32>> = HashMap::new();
        for c in chegadas.iter().filter(|c| c.shape_id == tr.shape_id) {
            por_ponto.entry(&c.ponto).or_default().push(c.t);
        }
        let Some((ponto, ts)) = por_ponto.into_iter().max_by_key(|(id, ts)| (ts.len(), std::cmp::Reverse(id.to_string()))) else {
            continue;
        };
        if ts.len() < 3 {
            continue;
        }
        let gaps: Vec<(i32, f64)> = ts.windows(2).map(|w| (w[1], (w[1] - w[0]) as f64 / 60.0)).collect();
        let mut ord: Vec<f64> = gaps.iter().map(|g| g.1).collect();
        ord.sort_by(|a, b| a.total_cmp(b));
        let mediana = if ord.len() % 2 == 1 { ord[ord.len() / 2] } else { (ord[ord.len() / 2 - 1] + ord[ord.len() / 2]) / 2.0 };
        let info = tr.pontos.iter().find(|p| p.id == ponto);
        for (t, g) in &gaps {
            let tipo = if *g < 2.0 {
                l.ind.comboios += 1;
                "comboio"
            } else if *g > 2.0 * mediana {
                l.ind.buracos += 1;
                "buraco"
            } else {
                continue;
            };
            eventos.push(Evento {
                tipo: tipo.to_string(),
                servico: l.servico.clone(),
                destino: tr.destino.clone(),
                ponto: ponto.to_string(),
                ponto_nome: info.map(|p| p.nome.clone()).unwrap_or_default(),
                lon: info.map_or(0.0, |p| p.lon),
                lat: info.map_or(0.0, |p| p.lat),
                t: *t,
                intervalo_min: (g * 10.0).round() / 10.0,
                mediana_min: (mediana * 10.0).round() / 10.0,
            });
        }
        melhor_mediana = Some(melhor_mediana.map_or(mediana, |m: f64| m.min(mediana)));
        let top = ord.last().copied().unwrap_or(0.0);
        maior = Some(maior.map_or(top, |m: f64| m.max(top)));
    }
    l.ind.intervalo_min = melhor_mediana.map(|m| (m * 10.0).round() / 10.0);
    l.ind.maior_intervalo_min = maior.map(|m| (m * 10.0).round() / 10.0);
}

struct Cols(HashMap<String, usize>);
impl Cols {
    fn new(h: &csv::StringRecord) -> Self {
        Cols(h.iter().enumerate().map(|(i, n)| (n.trim_start_matches('\u{feff}').to_string(), i)).collect())
    }
    fn get<'a>(&self, r: &'a csv::StringRecord, name: &str) -> &'a str {
        self.0.get(name).and_then(|i| r.get(*i)).unwrap_or("")
    }
}

struct Gtfs {
    linhas: Vec<Linha>,
}

impl Gtfs {
    fn ler(zip_path: &PathBuf, shapes_gps: &HashMap<String, HashSet<String>>) -> Result<Self> {
        let mut zip = zip::ZipArchive::new(File::open(zip_path).with_context(|| zip_path.display().to_string())?)?;
        let mut tabela = |nome: &str, f: &mut dyn FnMut(&Cols, &csv::StringRecord)| -> Result<()> {
            let entry = zip.by_name(nome)?;
            let mut rdr = csv::Reader::from_reader(Box::new(entry) as Box<dyn Read>);
            let h = Cols::new(rdr.headers()?);
            let mut rec = csv::StringRecord::new();
            while rdr.read_record(&mut rec)? {
                f(&h, &rec);
            }
            Ok(())
        };

        let mut agencias: HashMap<String, String> = HashMap::new();
        tabela("agency.txt", &mut |h, r| {
            agencias.insert(h.get(r, "agency_id").to_string(), h.get(r, "agency_name").to_string());
        })?;

        let mut linhas: Vec<Linha> = Vec::new();
        let mut por_route: HashMap<String, usize> = HashMap::new();
        let mut vistos: HashSet<String> = HashSet::new();
        tabela("routes.txt", &mut |h, r| {
            let servico = h.get(r, "route_short_name").to_string();
            if servico.is_empty() || !vistos.insert(servico.clone()) {
                return;
            }
            let cor = |c: &str, padrao: &str| if c.len() == 6 { format!("#{c}") } else { padrao.to_string() };
            por_route.insert(h.get(r, "route_id").to_string(), linhas.len());
            linhas.push(Linha {
                servico,
                route_id: h.get(r, "route_id").to_string(),
                nome: h.get(r, "route_long_name").to_string(),
                cor: cor(h.get(r, "route_color"), "#00508A"),
                cor_texto: cor(h.get(r, "route_text_color"), "#FFFFFF"),
                consorcio: agencias.get(h.get(r, "agency_id")).cloned().unwrap_or_default(),
                modo: match h.get(r, "route_type") {
                    "702" => "brt",
                    "200" => "frescao",
                    "0" | "900" => "vlt",
                    _ => "onibus",
                }
                .to_string(),
                ..Default::default()
            });
        })?;

        // Por linha e sentido: quantas viagens usa cada traçado, o letreiro e
        // uma viagem de exemplo (para tirar a sequência de pontos).
        struct Uso {
            n: u32,
            destino: String,
            trip: String,
        }
        let mut usos: HashMap<(usize, u8), HashMap<String, Uso>> = HashMap::new();
        tabela("trips.txt", &mut |h, r| {
            let Some(&li) = por_route.get(h.get(r, "route_id")) else { return };
            let shape = h.get(r, "shape_id");
            if shape.is_empty() {
                return;
            }
            let dir = h.get(r, "direction_id").parse::<u8>().unwrap_or(0);
            let u = usos.entry((li, dir)).or_default().entry(shape.to_string()).or_insert_with(|| Uso {
                n: 0,
                destino: h.get(r, "trip_headsign").to_string(),
                trip: h.get(r, "trip_id").to_string(),
            });
            u.n += 1;
        })?;

        // Escolha: o traçado mais usado de cada sentido, mais os que o GPS das
        // linhas em destaque realmente informa.
        let mut escolhidos: HashMap<String, (usize, u8, String)> = HashMap::new(); // shape -> (linha, dir, destino)
        let mut trip_do_shape: HashMap<String, String> = HashMap::new(); // trip -> shape
        for ((li, dir), shapes) in &usos {
            let extra = shapes_gps.get(&linhas[*li].servico);
            let top = shapes.iter().max_by_key(|(id, u)| (u.n, std::cmp::Reverse((*id).clone()))).map(|(id, _)| id.clone());
            for (id, u) in shapes {
                if Some(id) == top.as_ref() || extra.is_some_and(|e| e.contains(id)) {
                    escolhidos.insert(id.clone(), (*li, *dir, u.destino.clone()));
                    trip_do_shape.insert(u.trip.clone(), id.clone());
                }
            }
        }

        let mut geometria: HashMap<String, Vec<(u32, f64, f64)>> = HashMap::new();
        tabela("shapes.txt", &mut |h, r| {
            let id = h.get(r, "shape_id");
            if !escolhidos.contains_key(id) {
                return;
            }
            if let (Ok(seq), Ok(lat), Ok(lon)) = (
                h.get(r, "shape_pt_sequence").parse::<u32>(),
                h.get(r, "shape_pt_lat").parse::<f64>(),
                h.get(r, "shape_pt_lon").parse::<f64>(),
            ) {
                geometria.entry(id.to_string()).or_default().push((seq, lon, lat));
            }
        })?;

        let mut paradas: HashMap<String, (String, f64, f64)> = HashMap::new();
        tabela("stops.txt", &mut |h, r| {
            if let (Ok(lat), Ok(lon)) = (h.get(r, "stop_lat").parse::<f64>(), h.get(r, "stop_lon").parse::<f64>()) {
                paradas.insert(h.get(r, "stop_id").to_string(), (h.get(r, "stop_name").to_string(), lon, lat));
            }
        })?;

        let mut sequencias: HashMap<String, Vec<(u32, String)>> = HashMap::new();
        tabela("stop_times.txt", &mut |h, r| {
            let Some(shape) = trip_do_shape.get(h.get(r, "trip_id")) else { return };
            if let Ok(seq) = h.get(r, "stop_sequence").parse::<u32>() {
                sequencias.entry(shape.clone()).or_default().push((seq, h.get(r, "stop_id").to_string()));
            }
        })?;

        for (shape_id, (li, dir, destino)) in escolhidos {
            let Some(mut pts) = geometria.remove(&shape_id) else { continue };
            pts.sort_by_key(|p| p.0);
            let bruto: Vec<[f64; 2]> = pts.iter().map(|p| [p.1, p.2]).collect();
            let km = geo::comprimento_m(&bruto) / 1000.0;
            let coords = geo::simplificar(&bruto, 5.0).into_iter().map(|c| [geo::r5(c[0]), geo::r5(c[1])]).collect();
            let mut seq = sequencias.remove(&shape_id).unwrap_or_default();
            seq.sort_by_key(|s| s.0);
            let pontos = seq
                .into_iter()
                .filter_map(|(seq, id)| {
                    let (nome, lon, lat) = paradas.get(&id)?;
                    Some(Ponto { id, nome: nome.clone(), seq, lon: geo::r5(*lon), lat: geo::r5(*lat) })
                })
                .collect();
            linhas[li].tracados.push(Tracado { shape_id, direcao: dir, destino, km: (km * 10.0).round() / 10.0, coords, pontos });
        }
        linhas.retain(|l| !l.tracados.is_empty());
        for l in &mut linhas {
            l.tracados.sort_by(|a, b| a.direcao.cmp(&b.direcao).then(b.pontos.len().cmp(&a.pontos.len())));
        }
        Ok(Gtfs { linhas })
    }
}
