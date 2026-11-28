# Design System – SMTR / Prefeitura do Rio (Área de Transportes › Ônibus)

> Extraído de `https://transportes.prefeitura.rio/onibus/` em 28/11/2026, a partir dos estilos computados da página (valores reais do CSS em produção).
> Objetivo: permitir que a feature de integração de ônibus tenha **a mesma identidade visual** do portal da Secretaria Municipal de Transportes (SMTR).

---

## 1. Estrutura da página

```
┌──────────────────────────────────────────────────────────────┐
│ TOP BAR GLOBAL (#363636, 53px)  PREFEITURA.RIO  -A +A  ícones│
├──────────────────────────────────────────────────────────────┤
│ HEADER DA SECRETARIA (#004A80, ~94px)                        │
│ [Logo RIO] | Transportes     CONHEÇA  SERVIÇOS  ACESSO…  [🔍]│
├──────────────────────────────────────────────────────────────┤
│ CONTEÚDO (fundo #FFFFFF, container máx. 1200px)              │
│  TÍTULO H1 (azul #00508A, caixa alta)                        │
│  Breadcrumb · Publicado/Atualizado                           │
│  Texto corrido, links azuis em negrito, H2 azul              │
├──────────────────────────────────────────────────────────────┤
│ RODAPÉ (#E7E7E7) – endereço, ouvidoria, 1746, Diário Oficial │
└──────────────────────────────────────────────────────────────┘
  Botões flutuantes à direita: Acessibilidade (#00C0F4) e VLibras
```

---

## 2. Paleta de cores

| Token | Hex | RGB | Uso no site |
|---|---|---|---|
| `--rio-topbar-bg` | `#363636` | 54,54,54 | Fundo da top bar global (barra cinza escura) |
| `--rio-cyan` | `#12BBEF` | 18,187,239 | "PREFEITURA" no logotipo textual da top bar |
| `--rio-header-bg` | `#004A80` | 0,74,128 | Fundo do header da secretaria; texto do campo de busca |
| `--rio-primary` | `#00508A` | 0,80,138 | Títulos H1/H2, links de conteúdo |
| `--rio-text` | `#181818` | 24,24,24 | Texto padrão do corpo |
| `--rio-text-2` | `#333333` | 51,51,51 | Texto secundário |
| `--rio-text-footer` | `#424242` | 66,66,66 | Textos e títulos do rodapé |
| `--rio-green` | `#0BB975` | 11,185,117 | Cor padrão de links globais (skip-links, marcas) |
| `--rio-accessibility` | `#00C0F4` | 0,192,244 | Botão flutuante de acessibilidade |
| `--rio-action` | `#1863DC` | 24,99,220 | Botões de ação (banner de cookies / CTAs) |
| `--rio-footer-bg` | `#E7E7E7` | 231,231,231 | Fundo do rodapé |
| `--rio-border` | `#F4F4F4` | 244,244,244 | Divisores suaves |
| `--rio-muted` | `#85868C` | 133,134,140 | Texto desabilitado / auxiliar |
| `--rio-white` | `#FFFFFF` | 255,255,255 | Fundo do conteúdo, texto sobre fundos escuros |

**Hierarquia de azuis:** `#004A80` (header, mais escuro) → `#00508A` (títulos/links) → `#1863DC` (botões) → `#12BBEF` / `#00C0F4` (destaques ciano).

---

## 3. Tipografia

### Família
O site usa **Cera Pro** (fonte comercial da TypeMates), carregada com nomes separados por peso:

| Nome no CSS | Peso | Uso |
|---|---|---|
| `cera_proregular` | 400 / 600 | Corpo, parágrafos, links |
| `cera_promedium` | 500 | Breadcrumb, metadados, "Conheça a estrutura" |
| `cera_probold` | 700 / 900 | Menu, logo "PREFEITURA.RIO", busca |
| `cera_problack` | 900 | H1, H2, títulos do rodapé |

> ⚠️ **Licença:** Cera Pro é paga. Se o projeto não for hospedado pela Prefeitura (que já possui a licença), use um fallback gratuito de estilo geométrico parecido: **Outfit** ou **Mulish** (Google Fonts).

```css
--rio-font: "Cera Pro", "cera_proregular", "Outfit", "Mulish", Arial, sans-serif;
```

### Escala tipográfica

| Elemento | Tamanho / Altura de linha | Peso | Cor | Extra |
|---|---|---|---|---|
| H1 (título da página) | 35px / 42px | Black (900) | `#00508A` | `text-transform: uppercase` |
| H2 (seção) | 30px / 36px | Black (900) | `#00508A` | — |
| Corpo (`p`) | 16px / 24px | 400 | `#181818` | — |
| Link de conteúdo | 16px | 600 | `#00508A` | sem sublinhado |
| Menu do header | 16px | Bold (900) | `#FFFFFF` | `uppercase` |
| Subtítulo do header ("Transportes") | 20px / 30px | 400–600 | `#FFFFFF` | — |
| Logo textual top bar | 25px | Bold 700 | `#12BBEF` + `#FFFFFF` | "PREFEITURA" ciano, ".RIO" branco |
| Breadcrumb | 12px / 23px | Medium 500 | `#181818` | separador `>` |
| Metadados (data) | 12px / 20px | Medium 500 | `#181818` | separador `|` |
| Rodapé – título | 14px / 16px | Black | `#424242` | `uppercase` |
| Rodapé – texto | 14px / 16px | 400 | `#424242` | — |
| Botão | 14px / 24px | 500 | ver seção 6 | — |

---

## 4. Top bar (barra global da Prefeitura)

- **Fundo:** `#363636`
- **Altura:** 53px · **Padding:** `8px 16px`
- **Esquerda:** logotipo textual `PREFEITURA` (`#12BBEF`) + `.RIO` (`#FFFFFF`), Cera Pro Bold 25px
- **Centro:** controles de acessibilidade `-A` `+A` (texto branco, bold) e ícone de audiodescrição
- **Direita:** ícones brancos (Carioca Digital, 1746, Acesso à Informação, LGPD) e redes sociais (Twitter/X, Facebook, Instagram, YouTube) em quadrados brancos com ícone escuro

```css
.rio-topbar {
  background: var(--rio-topbar-bg);
  height: 53px;
  padding: 8px 16px;
  display: flex; align-items: center; justify-content: space-between;
}
.rio-topbar__brand { font: 700 25px/1.14 var(--rio-font); color: var(--rio-cyan); text-decoration: none; }
.rio-topbar__brand span { color: #fff; }
.rio-topbar__font-ctrl { color: #fff; font-weight: 700; font-size: 16px; }
```

---

## 5. Header da secretaria

- **Fundo:** `#004A80` · **Altura:** ~94px · **Container:** máx. 1200px centralizado
- **Esquerda:** logo "PREFEITURA RIO" (brasão + wordmark brancos), divisor vertical branco fino, texto **"Transportes"** branco 20px
- **Menu:** links brancos, Cera Pro Bold 16px, CAIXA ALTA, padding 8px, line-height compacto (~12.5px — itens de duas linhas como "ACESSO À INFORMAÇÃO" ficam empilhados)
- **Busca:** input branco, raio 4px, altura 50px, padding `6px 12px`, placeholder "O que você procura?" em `#004A80` Bold, ícone de lupa à direita

```css
.rio-header { background: var(--rio-header-bg); }
.rio-header__inner { max-width: 1200px; margin: 0 auto; height: 94px; display: flex; align-items: center; gap: 24px; padding: 0 15px; }
.rio-header__section { color: #fff; font-size: 20px; line-height: 30px; padding-left: 16px; border-left: 1px solid rgba(255,255,255,.8); }
.rio-nav a { color: #fff; font: 900 16px/1 var(--rio-font); text-transform: uppercase; padding: 8px; text-decoration: none; }
.rio-search input {
  background: #fff; color: var(--rio-header-bg);
  font: 700 16px var(--rio-font);
  height: 50px; padding: 6px 12px; border: 1px solid #fff; border-radius: 4px; width: 230px;
}
.rio-search input::placeholder { color: var(--rio-header-bg); }
```

---

## 6. Botões

O site institucional quase não usa botões no conteúdo (prefere links em negrito). O padrão de botão visível é o do banner de cookies, com **cantos quase retos (2px)** — use-o como base:

| Variante | Fundo | Texto | Borda | Raio | Padding | Altura |
|---|---|---|---|---|---|---|
| **Primário** | `#1863DC` | `#FFFFFF` | 1.6px `#1863DC` | 2px | `8px 27px` | 43px |
| **Secundário (outline)** | transparente | `#1863DC` | 1.6px `#1863DC` | 2px | `8px 27px` | 43px |
| **Institucional** (sugestão p/ manter coerência com o header) | `#004A80` | `#FFFFFF` | — | 2px | `8px 27px` | 43px |

Fonte: Cera Pro 14px, peso 500, line-height 24px.

```css
.rio-btn { font: 500 14px/24px var(--rio-font); padding: 8px 27px; border-radius: 2px; border: 1.6px solid var(--rio-action); cursor: pointer; }
.rio-btn--primary { background: var(--rio-action); color: #fff; }
.rio-btn--outline { background: transparent; color: var(--rio-action); }
.rio-btn--institutional { background: var(--rio-header-bg); border-color: var(--rio-header-bg); color: #fff; }
.rio-btn:hover { filter: brightness(.92); }
.rio-btn:focus-visible { outline: 3px solid var(--rio-cyan); outline-offset: 2px; }
```

---

## 7. Área de conteúdo

- **Fundo:** `#FFFFFF` · **Container:** `max-width: 1200px`, padding lateral 15px
- **Ordem:** H1 → breadcrumb ("Início > Ônibus") → metadados ("Publicado em … | Atualizado em …") → texto
- **Links de documentos/resoluções:** azul `#00508A`, peso 600, CAIXA ALTA no início, sem sublinhado
- Listas usam numeração romana em texto ("I –", "II –")

```css
body { margin: 0; background: #fff; color: var(--rio-text); font: 400 16px/24px var(--rio-font); }
.rio-container { max-width: 1200px; margin: 0 auto; padding: 0 15px; }
h1 { color: var(--rio-primary); font: 900 35px/42px var(--rio-font); text-transform: uppercase; margin: 40px 0 16px; }
h2 { color: var(--rio-primary); font: 900 30px/36px var(--rio-font); }
.rio-breadcrumb, .rio-meta { font: 500 12px/20px var(--rio-font); color: var(--rio-text); }
.rio-content a { color: var(--rio-primary); font-weight: 600; text-decoration: none; }
.rio-content a:hover { text-decoration: underline; }
```

---

## 8. Rodapé

- **Fundo:** `#E7E7E7` · padding lateral 15px
- **Colunas:** capa do Diário Oficial + "CONHEÇA A ESTRUTURA DA PREFEITURA" | descrição da SMTR | endereço/ouvidoria | 1746/portal
- **Títulos:** Cera Pro Black 14px, CAIXA ALTA, `#424242` (ex.: "ENDEREÇO DO ÓRGÃO:")
- **Texto:** 14px / 16px, `#424242`; rótulos inline em bold ("CEP:", "Horário de atendimento:")

```css
.rio-footer { background: var(--rio-footer-bg); color: var(--rio-text-footer); padding: 40px 15px; font-size: 14px; line-height: 16px; }
.rio-footer h4 { font: 900 14px/16px var(--rio-font); text-transform: uppercase; margin: 0 0 12px; }
```

---

## 9. Acessibilidade (obrigatório para manter paridade)

- Botão flutuante de acessibilidade fixo à direita, fundo `#00C0F4`, ícone branco (~50×50px)
- Widget **VLibras** (botão azul com mãos, canto direito) — integrar via `https://vlibras.gov.br/app`
- Controles de fonte **-A / +A** na top bar
- Skip-links "Pular para o conteúdo" (cor `#0BB975`, ocultos até receber foco)
- Garantir contraste AA: texto branco sobre `#004A80`/`#363636` ✔; `#00508A` sobre branco ✔

---

## 10. Tokens prontos (CSS)

```css
:root {
  /* Cores */
  --rio-topbar-bg: #363636;
  --rio-header-bg: #004A80;
  --rio-primary: #00508A;
  --rio-action: #1863DC;
  --rio-cyan: #12BBEF;
  --rio-accessibility: #00C0F4;
  --rio-green: #0BB975;
  --rio-text: #181818;
  --rio-text-2: #333333;
  --rio-text-footer: #424242;
  --rio-muted: #85868C;
  --rio-border: #F4F4F4;
  --rio-footer-bg: #E7E7E7;
  --rio-white: #FFFFFF;

  /* Tipografia */
  --rio-font: "Cera Pro", "cera_proregular", "Outfit", "Mulish", Arial, sans-serif;
  --rio-fs-h1: 35px;  --rio-lh-h1: 42px;
  --rio-fs-h2: 30px;  --rio-lh-h2: 36px;
  --rio-fs-body: 16px; --rio-lh-body: 24px;
  --rio-fs-small: 12px;
  --rio-fs-btn: 14px;

  /* Layout */
  --rio-container: 1200px;
  --rio-topbar-h: 53px;
  --rio-header-h: 94px;
  --rio-radius-btn: 2px;
  --rio-radius-input: 4px;
}
```

## 11. Tokens para Tailwind (opcional)

```js
// tailwind.config.js
theme: {
  extend: {
    colors: {
      rio: {
        topbar: '#363636', header: '#004A80', primary: '#00508A',
        action: '#1863DC', cyan: '#12BBEF', a11y: '#00C0F4', green: '#0BB975',
        text: '#181818', footer: '#E7E7E7', 'footer-text': '#424242', muted: '#85868C',
      },
    },
    fontFamily: { rio: ['Cera Pro', 'Outfit', 'Mulish', 'Arial', 'sans-serif'] },
    maxWidth: { rio: '1200px' },
    borderRadius: { 'rio-btn': '2px', 'rio-input': '4px' },
  },
}
```

---

## 12. Esqueleto HTML de referência

```html
<nav class="rio-topbar">
  <a class="rio-topbar__brand" href="https://prefeitura.rio">PREFEITURA<span>.RIO</span></a>
  <div><button class="rio-topbar__font-ctrl">-A</button><button class="rio-topbar__font-ctrl">+A</button></div>
  <!-- ícones de serviços e redes sociais -->
</nav>

<header class="rio-header">
  <div class="rio-header__inner">
    <img src="logo-prefeitura-rio-branco.svg" alt="Prefeitura Rio" height="49">
    <span class="rio-header__section">Transportes</span>
    <nav class="rio-nav"><a href="#">Conheça</a><a href="#">Serviços</a><a href="#">Acesso à Informação</a></nav>
    <form class="rio-search"><input type="search" placeholder="O que você procura?"></form>
  </div>
</header>

<main class="rio-container rio-content">
  <h1>Ônibus</h1>
  <p class="rio-breadcrumb">Início &gt; Ônibus</p>
  <p class="rio-meta">Publicado em 21/12/2021 - 09:05 | Atualizado em 24/09/2026 - 18:12</p>
  <!-- feature de integração aqui -->
  <button class="rio-btn rio-btn--primary">Consultar linha</button>
  <button class="rio-btn rio-btn--outline">Ver itinerário</button>
</main>

<footer class="rio-footer"> … </footer>
```

---

### Observações
- **Logos e brasão** são marcas oficiais da Prefeitura do Rio — use apenas os arquivos oficiais e com autorização da SMTR/IPLANRIO.
- O azul `#1863DC` vem do componente de cookies (CookieYes) do portal; se quiser fidelidade estrita ao "núcleo" institucional, use a variante `rio-btn--institutional` (`#004A80`).
- Valores extraídos de uma viewport desktop (~1020px); o site usa Bootstrap (`navbar-expand-lg`), então em telas < 992px o menu colapsa em hambúrguer.
