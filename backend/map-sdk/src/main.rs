//! `map-sdk`: o SDK de mapa do Monitor de Mobilidade.
//!
//! - `map-sdk serve` (padrão): sobe o servidor HTTP com
//!   - `/engine/*`: o motor gpui-maps compilado para wasm (pasta `engine/`);
//!   - `/api/*`: linhas, traçados, frota, chegadas e indicadores;
//!   - `/*`: o frontend React já compilado (`FRONTEND_DIST`), com fallback de SPA.
//! - `map-sdk ingest <pasta mobilidade> [saida]`: gera `data/bundle.json.gz`.

mod geo;
mod ingest;
mod model;

use anyhow::{Context, Result};
use axum::{
    extract::{Path as AxPath, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use model::*;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::Read,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tower_http::{
    compression::CompressionLayer,
    cors::CorsLayer,
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};

/// Respostas JSON prontas, serializadas uma vez na partida.
struct App {
    fixos: HashMap<String, Arc<Vec<u8>>>,
    clientes: Mutex<Vec<Value>>,
}

fn env_path(var: &str, padrao: &str) -> PathBuf {
    std::env::var(var).map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(padrao))
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("ingest") => {
            let mobilidade = PathBuf::from(args.get(1).context("uso: map-sdk ingest <pasta mobilidade> [saida]")?);
            let saida = args.get(2).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("data/bundle.json.gz"));
            ingest::run(&mobilidade, &saida)
        }
        Some("serve") | None => serve(),
        Some(outro) => anyhow::bail!("comando desconhecido: {outro} (use `serve` ou `ingest`)"),
    }
}

fn carregar_bundle(path: &PathBuf) -> Result<Bundle> {
    let mut texto = Vec::new();
    flate2::read::GzDecoder::new(std::fs::File::open(path).with_context(|| format!("abrindo {}", path.display()))?)
        .read_to_end(&mut texto)?;
    Ok(serde_json::from_slice(&texto)?)
}

fn preparar(b: &Bundle) -> HashMap<String, Arc<Vec<u8>>> {
    let mut m = HashMap::new();
    let mut put = |k: String, v: Value| {
        m.insert(k, Arc::new(serde_json::to_vec(&v).unwrap()));
    };

    put("meta".into(), json!({
        "t0": b.t0, "t1": b.t1, "dia": b.dia,
        "linhas": b.linhas.len(),
        "veiculos": b.frota.len(),
        "destaques": b.linhas.iter().filter(|l| l.destaque).map(|l| &l.servico).collect::<Vec<_>>(),
    }));

    // Lista de linhas, sem geometria.
    let lista: Vec<Value> = b
        .linhas
        .iter()
        .map(|l| {
            json!({
                "servico": l.servico, "nome": l.nome, "cor": l.cor, "cor_texto": l.cor_texto,
                "consorcio": l.consorcio, "modo": l.modo, "destaque": l.destaque, "ind": l.ind,
                "km": l.tracados.first().map(|t| t.km),
                "pontos": l.tracados.first().map(|t| t.pontos.len()),
            })
        })
        .collect();
    put("linhas".into(), json!(lista));

    // A rede inteira como GeoJSON leve: o traçado principal de cada sentido.
    let mut feats = Vec::new();
    for l in &b.linhas {
        let mut dirs = Vec::new();
        for t in &l.tracados {
            if dirs.contains(&t.direcao) {
                continue;
            }
            dirs.push(t.direcao);
            feats.push(json!({
                "type": "Feature",
                "properties": {
                    "servico": l.servico, "cor": l.cor, "consorcio": l.consorcio, "modo": l.modo,
                    "vel": l.ind.vel_media, "veiculos": l.ind.veiculos,
                },
                "geometry": { "type": "LineString", "coordinates": geo::simplificar(&t.coords, 25.0) },
            }));
        }
    }
    put("rede".into(), json!({ "type": "FeatureCollection", "features": feats }));

    for l in &b.linhas {
        put(format!("linha/{}", l.servico), json!(l));
    }
    for (s, v) in &b.replay {
        put(format!("replay/{s}"), json!(v));
    }
    for (s, v) in &b.chegadas {
        put(format!("chegadas/{s}"), json!(v));
    }
    put("frota".into(), json!(b.frota));
    put("eventos".into(), json!(b.eventos));
    m
}

fn json_bytes(bytes: Arc<Vec<u8>>) -> Response {
    ([(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "public, max-age=300")], bytes.as_ref().clone())
        .into_response()
}

async fn fixo(State(app): State<Arc<App>>, chave: &str) -> Response {
    match app.fixos.get(chave) {
        Some(b) => json_bytes(b.clone()),
        None => (StatusCode::NOT_FOUND, Json(json!({ "erro": "não encontrado" }))).into_response(),
    }
}

#[tokio::main]
async fn serve() -> Result<()> {
    let data = env_path("MAP_SDK_DATA", "data/bundle.json.gz");
    let engine = env_path("MAP_SDK_ENGINE", "engine");
    let frontend = env_path("FRONTEND_DIST", "../../frontend/dist");
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);

    let bundle = carregar_bundle(&data)?;
    eprintln!("dados: {} linhas, {} veículos, {} eventos ({})", bundle.linhas.len(), bundle.frota.len(), bundle.eventos.len(), data.display());
    let app = Arc::new(App { fixos: preparar(&bundle), clientes: Mutex::new(Vec::new()) });
    drop(bundle);

    macro_rules! rota_fixa {
        ($chave:expr) => {
            get(|s: State<Arc<App>>| async move { fixo(s, $chave).await })
        };
    }
    macro_rules! rota_servico {
        ($prefixo:expr) => {
            get(|s: State<Arc<App>>, AxPath(servico): AxPath<String>| async move { fixo(s, &format!("{}/{}", $prefixo, servico)).await })
        };
    }

    let api = Router::new()
        .route("/health", get(|| async { Json(json!({ "ok": true })) }))
        .route("/meta", rota_fixa!("meta"))
        .route("/linhas", rota_fixa!("linhas"))
        .route("/rede.geojson", rota_fixa!("rede"))
        .route("/frota", rota_fixa!("frota"))
        .route("/eventos", rota_fixa!("eventos"))
        .route("/linhas/{servico}", rota_servico!("linha"))
        .route("/linhas/{servico}/replay", rota_servico!("replay"))
        .route("/linhas/{servico}/chegadas", rota_servico!("chegadas"))
        .route(
            "/clientes",
            post(|State(app): State<Arc<App>>, Json(c): Json<Value>| async move {
                let mut lista = app.clientes.lock().unwrap();
                lista.push(c);
                Json(json!({ "ok": true, "id": lista.len() }))
            })
            .get(|State(app): State<Arc<App>>| async move { Json(json!(*app.clientes.lock().unwrap())) }),
        )
        .fallback(|| async { (StatusCode::NOT_FOUND, Json(json!({ "erro": "rota desconhecida" }))) })
        .with_state(app)
        .layer(CorsLayer::permissive());

    // O motor muda só quando é recompilado: cache de 1 h, revalidado.
    let engine_svc = tower::ServiceBuilder::new()
        .layer(SetResponseHeaderLayer::if_not_present(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=3600")))
        .service(ServeDir::new(&engine).precompressed_gzip());

    let mut router = Router::new().nest("/api", api).nest_service("/engine", engine_svc);
    if frontend.join("index.html").exists() {
        eprintln!("frontend: {}", frontend.display());
        router = router.fallback_service(ServeDir::new(&frontend).fallback(ServeFile::new(frontend.join("index.html"))));
    } else {
        eprintln!("frontend: {} não existe; servindo só /api e /engine", frontend.display());
    }
    let router = router.layer(CompressionLayer::new());

    // `::` aceita IPv6 e IPv4: a rede privada do Railway (`*.railway.internal`) é IPv6.
    let listener = match tokio::net::TcpListener::bind(("::", port)).await {
        Ok(l) => l,
        Err(_) => tokio::net::TcpListener::bind(("0.0.0.0", port)).await?,
    };
    eprintln!("map-sdk em http://0.0.0.0:{port}  (motor: {})", engine.display());
    axum::serve(listener, router).await?;
    Ok(())
}
