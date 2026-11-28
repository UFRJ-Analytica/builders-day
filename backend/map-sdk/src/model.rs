//! O formato do `data/bundle.json.gz`: o que o `ingest` escreve e o servidor lê.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Bundle {
    /// Janela do replay, em segundos Unix (UTC).
    pub t0: i64,
    pub t1: i64,
    /// Data de referência dos dados, texto livre para a interface.
    pub dia: String,
    pub linhas: Vec<Linha>,
    /// Replay em resolução cheia das linhas em destaque, por serviço.
    pub replay: BTreeMap<String, Vec<Veiculo>>,
    /// Frota inteira, amostrada (um ponto a cada ~45 s).
    pub frota: Vec<Veiculo>,
    /// Chegadas observadas das linhas em destaque, por serviço.
    pub chegadas: BTreeMap<String, Vec<Chegada>>,
    pub eventos: Vec<Evento>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Linha {
    /// O que o passageiro vê no letreiro (`route_short_name`). Sempre texto.
    pub servico: String,
    pub route_id: String,
    pub nome: String,
    pub cor: String,
    pub cor_texto: String,
    pub consorcio: String,
    pub modo: String,
    pub destaque: bool,
    pub tracados: Vec<Tracado>,
    pub ind: Indicadores,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Tracado {
    pub shape_id: String,
    pub direcao: u8,
    pub destino: String,
    pub km: f64,
    /// `[lon, lat]`, simplificado (~5 m).
    pub coords: Vec<[f64; 2]>,
    pub pontos: Vec<Ponto>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Ponto {
    pub id: String,
    pub nome: String,
    pub seq: u32,
    pub lon: f64,
    pub lat: f64,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Indicadores {
    /// Veículos distintos vistos na janela.
    pub veiculos: u32,
    /// Velocidade média dos registros em movimento (unidade compatível com km/h).
    pub vel_media: f64,
    /// Parte dos registros com velocidade zero, 0..1.
    pub parado: f64,
    /// Intervalo mediano entre passagens no ponto mais movimentado, em minutos.
    pub intervalo_min: Option<f64>,
    pub comboios: u32,
    pub buracos: u32,
    pub maior_intervalo_min: Option<f64>,
}

/// Um veículo e a sua trilha. `d` é plano, de 4 em 4: `[dt, dx, dy, v]`,
/// com `dt` em segundos, `dx`/`dy` em 1e-5 grau e `v` a velocidade
/// (-1 = nula). O primeiro grupo é absoluto (`t - t0`, `lon*1e5`, `lat*1e5`);
/// os seguintes são diferenças para o anterior.
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Veiculo {
    pub id: String,
    pub s: String,
    pub d: Vec<i32>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Chegada {
    pub ponto: String,
    /// Segundos desde `t0`.
    pub t: i32,
    pub veiculo: String,
    pub shape_id: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Evento {
    /// `comboio` ou `buraco`.
    pub tipo: String,
    pub servico: String,
    pub destino: String,
    pub ponto: String,
    pub ponto_nome: String,
    pub lon: f64,
    pub lat: f64,
    /// Segundos desde `t0`.
    pub t: i32,
    /// O intervalo que gerou o evento, em minutos.
    pub intervalo_min: f64,
    pub mediana_min: f64,
}
