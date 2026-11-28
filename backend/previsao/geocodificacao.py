"""Endereço -> latitude/longitude pelo Nominatim (OpenStreetMap), limitado ao município do Rio.

Política de uso do Nominatim: no máximo 1 requisição por segundo e um User-Agent que
identifique a aplicação. Os resultados ficam em cache na memória.
"""
import json, threading, time, urllib.parse, urllib.request

URL = "https://nominatim.openstreetmap.org/search"
CAIXA_RIO = "-43.80,-22.75,-43.09,-23.09"  # oeste, norte, leste, sul
_cache = {}; _trava = threading.Lock(); _ultima = [0.0]


def geocodifica(endereco, limite=3):
    """Lista de {nome, lat, lon} para o endereço, a mais provável primeiro."""
    chave = endereco.strip().lower()
    if chave in _cache: return _cache[chave]
    params = {"q": endereco if "rio de janeiro" in chave else f"{endereco}, Rio de Janeiro",
              "format": "jsonv2", "limit": limite, "countrycodes": "br", "viewbox": CAIXA_RIO, "bounded": 1}
    with _trava:
        espera = 1.0 - (time.time() - _ultima[0])
        if espera > 0: time.sleep(espera)
        req = urllib.request.Request(URL + "?" + urllib.parse.urlencode(params),
                                     headers={"User-Agent": "monitor-mobilidade-rio/1.0", "Accept-Language": "pt-BR"})
        with urllib.request.urlopen(req, timeout=20) as r: dados = json.loads(r.read().decode("utf-8"))
        _ultima[0] = time.time()
    res = [{"nome": d.get("display_name", ""), "lat": float(d["lat"]), "lon": float(d["lon"])} for d in dados]
    _cache[chave] = res
    return res
