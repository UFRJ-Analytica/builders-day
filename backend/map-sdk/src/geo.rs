//! Geometria e tempo, sem dependências.

/// Arredonda para 5 casas (~1 m).
pub fn r5(v: f64) -> f64 {
    (v * 1e5).round() / 1e5
}

/// `2026-11-21T13:00:00Z` (com ou sem fração de segundo) em segundos Unix.
pub fn parse_iso(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() < 19 {
        return None;
    }
    let n = |a: usize, z: usize| s.get(a..z)?.parse::<i64>().ok();
    let (y, m, d) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    let (hh, mm, ss) = (n(11, 13)?, n(14, 16)?, n(17, 19)?);
    // Dias desde 1970-01-01 (algoritmo civil de Howard Hinnant).
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2.rem_euclid(400);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some((era * 146097 + doe - 719468) * 86400 + hh * 3600 + mm * 60 + ss)
}

/// Metros por grau em torno do Rio (aproximação plana, suficiente na cidade).
const M_LAT: f64 = 110_574.0;
const M_LON: f64 = 111_320.0 * 0.9211; // cos(22,9°)

fn xy(c: [f64; 2]) -> (f64, f64) {
    (c[0] * M_LON, c[1] * M_LAT)
}

pub fn dist_m(a: [f64; 2], b: [f64; 2]) -> f64 {
    let (ax, ay) = xy(a);
    let (bx, by) = xy(b);
    ((ax - bx).powi(2) + (ay - by).powi(2)).sqrt()
}

pub fn comprimento_m(c: &[[f64; 2]]) -> f64 {
    c.windows(2).map(|w| dist_m(w[0], w[1])).sum()
}

fn dist_segmento_m(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (px, py) = xy(p);
    let (ax, ay) = xy(a);
    let (bx, by) = xy(b);
    let (dx, dy) = (bx - ax, by - ay);
    let len2 = dx * dx + dy * dy;
    let t = if len2 > 0.0 { (((px - ax) * dx + (py - ay) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
    ((px - ax - t * dx).powi(2) + (py - ay - t * dy).powi(2)).sqrt()
}

/// Douglas-Peucker iterativo, tolerância em metros.
pub fn simplificar(c: &[[f64; 2]], tol_m: f64) -> Vec<[f64; 2]> {
    if c.len() < 3 {
        return c.to_vec();
    }
    let mut manter = vec![false; c.len()];
    manter[0] = true;
    manter[c.len() - 1] = true;
    let mut pilha = vec![(0usize, c.len() - 1)];
    while let Some((a, b)) = pilha.pop() {
        let (mut pior, mut idx) = (0.0, 0);
        for i in a + 1..b {
            let d = dist_segmento_m(c[i], c[a], c[b]);
            if d > pior {
                (pior, idx) = (d, i);
            }
        }
        if pior > tol_m {
            manter[idx] = true;
            pilha.push((a, idx));
            pilha.push((idx, b));
        }
    }
    c.iter().zip(manter).filter(|(_, m)| *m).map(|(p, _)| *p).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso() {
        assert_eq!(parse_iso("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_iso("2026-11-21T13:00:00Z"), Some(1_795_266_000));
        assert_eq!(parse_iso("2026-11-21T13:00:00.123Z"), Some(1_795_266_000));
        assert_eq!(parse_iso("x"), None);
    }

    #[test]
    fn simplifica_reta() {
        let c = [[-43.2, -22.9], [-43.19, -22.9], [-43.18, -22.9]];
        assert_eq!(simplificar(&c, 5.0).len(), 2);
    }
}
