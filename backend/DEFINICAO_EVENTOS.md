# Especificação e Definição dos Eventos Operacionais (SMTR Rio)

Este documento define formalmente os **5 eventos operacionais**, as bases de dados de referência, as regras de disparo, a formulação analítica do **Grau de Confiança** e as políticas de **Triagem e Envio ao Público** para o Monitor Inteligente da Mobilidade da Prefeitura do Rio de Janeiro.

Todos os parâmetros descritos abaixo são **100% configuráveis e alteráveis** no arquivo [config/parametros_eventos.json](file:///C:/Users/nb1_l/Documents/Giovanni/analytica/builders_day/builders-day/backend/config/parametros_eventos.json).

---

## 1. Dados de Referência (Ground Truth)

Como 98,2% das linhas do Rio operam por intervalo (`frequencies.txt`) e não por horário fixo (`stop_times.txt`), os dados de referência cruzam duas fontes:

1. **Planejado (GTFS)**:
   - `shapes.txt`: Traçado geométrico oficial com projeção ortogonal Euclidiana plana. Tolerância de buffer: $off \le 60\text{ m}$.
   - `frequencies.txt`: Intervalo programado ($H_{plan}$) por linha, sentido e faixa horária (ex: Linha 557 aos sábados tem $H_{plan} = 10\text{ min}$ sentido Copacabana e $12\text{ min}$ sentido Rio das Pedras).
   - `stops.txt` + `stop_times.txt`: Posição e sequência ordenada de paradas e ponto regulador/terminal (`stop_sequence = 0`).
2. **Realizado (Operacional Dinâmico e Histórico)**:
   - Headway mediano móvel ($H_{med}$) medido dinamicamente na janela recente nas paradas de maior fluxo.
   - Histórico de velocidades típicas por trecho e chegadas observadas anteriores.

---

## 2. Definição Formal dos 5 Eventos

### 2.1. Comboio (Bunching)
- **Definição**: Dois ou mais veículos da mesma linha e sentido operando excessivamente próximos, gerando ineficiência de frota.
- **Dado de Referência**: Regra oficial da SMTR em `guia.md`: *"Comboio é intervalo menor que 2 minutos"*.
- **Parâmetros Alteráveis**:
  - `comboio.max_headway_sec`: `120` segundos (limiar de corte no mesmo ponto).
  - `comboio.max_distancia_shape_m`: `300.0` metros (no traçado).
  - `comboio.min_velocidade_kmh`: `5.0` km/h (evita falsos alertas em pontos parados).
  - `comboio.cooldown_sec`: `300` segundos.
- **Evidência Registrada**:
  `gps.jsonl: passagens de C30075 às 13:01:17Z e C30117 às 13:01:22Z neste ponto | medido=5s; limiar_comboio=120s`

### 2.2. Buraco de Intervalo (Headway Gap)
- **Definição**: Espaçamento temporal excessivo entre duas passagens consecutivas da mesma linha na mesma parada, deixando os passageiros desassistidos.
- **Dado de Referência**: Regra oficial da SMTR em `guia.md`: *"Buraco é intervalo maior que o dobro da mediana"*.
- **Parâmetros Alteráveis**:
  - `buraco.fator_mediana`: `2.0` (multiplicador da mediana observada recente $H_{med}$).
  - `buraco.fator_planejado`: `1.8` (multiplicador do intervalo programado no GTFS $H_{plan}$).
  - `buraco.min_intervalo_absoluto_sec`: `720` segundos (piso de 12 min).
  - `buraco.tamanho_janela_passagens`: `10` passagens para calcular $H_{med}$.
  - `buraco.cooldown_sec`: `600` segundos.
- **Evidência Registrada**:
  `gps.jsonl: passagens de C30049 às 13:00:23Z e C30075 às 13:25:25Z neste ponto | medido=25.0min; limiar_buraco=24.0min (fator_mediana=2.0x, h_mediana=12.0min, h_planejado=12min)`

### 2.3. Mudança de Itinerário (Desvio / Detour)
- **Definição**: Veículo em operação comercial que deixa de cumprir o traçado geométrico estipulado no GTFS.
- **Dado de Referência**: Polilinha do shape ativo (`shapes.txt`) via projeção ortogonal.
- **Parâmetros Alteráveis**:
  - `desvio.min_afastamento_m`: `100.0` metros de afastamento lateral perpendicular.
  - `desvio.buffer_tolerancia_m`: `60.0` metros (limite da SMTR para traçado normal).
  - `desvio.min_pings_consecutivos`: `3` pings (filtro anti-ruído de GPS).
  - `desvio.min_duracao_sec`: `120` segundos contínuos fora do traçado.
  - `desvio.min_velocidade_kmh`: `5.0` km/h.
  - `desvio.cooldown_sec`: `600` segundos.
- **Evidência Registrada**:
  `gps.jsonl: 6 registros de C30117 entre 13:18:43Z e 13:21:30Z em [-22.9750, -43.1918] | afastamento_max=223m; limiar_desvio=100.0m; duracao=167s (min=120s)`

### 2.4. Atraso (Delay / Retenção Severa)
- **Definição**: Veículo bloqueado no traçado por retenção severa de trânsito ou progressão muito abaixo do tempo nominal.
- **Dado de Referência**: Velocidade mediana do sistema (~15 km/h) e tempos nominais de `stop_times.txt`.
- **Parâmetros Alteráveis**:
  - `atraso.vel_max_retencao_kmh`: `3.0` km/h.
  - `atraso.tempo_min_retencao_sec`: `420` segundos (7 min) parado/congestionado.
  - `atraso.fator_tempo_nominal`: `1.5` multiplicador de tempo nominal de trecho.
  - `atraso.cooldown_sec`: `900` segundos.
- **Evidência Registrada**:
  `gps.jsonl: C30077 parado/congestionado há 7 min em [-22.96759, -43.33612] | vel=0.0km/h (limiar<3.0km/h); duracao_retencao=420s (limiar>=420s)`

### 2.5. Viagem que Não Saiu (Falha de Despacho no Terminal)
- **Definição**: Partida programada a partir da origem que não ocorreu no horário de intervalo previsto, ou ônibus parado no ponto regulador por tempo excessivo sem iniciar viagem.
- **Dado de Referência**: `frequencies.txt` do GTFS associado ao ponto regulador inicial (`stop_sequence = 0`).
- **Parâmetros Alteráveis**:
  - `viagem_nao_saiu.raio_terminal_m`: `250.0` metros em torno do terminal.
  - `viagem_nao_saiu.fator_retencao_terminal`: `2.5` $\times H_{plan}$ (ônibus retido sem sair).
  - `viagem_nao_saiu.fator_gap_terminal`: `2.0` $\times H_{plan}$ (janela sem nenhuma saída no terminal).
  - `viagem_nao_saiu.min_gap_absoluto_sec`: `1200` segundos (20 min).
  - `viagem_nao_saiu.cooldown_sec`: `900` segundos.
- **Evidência Registrada**:
  `gps.jsonl: C30074 estacionado a 192 m do terminal 1uq4 desde 13:06:56Z | retencao_medida=25min; limiar_retencao=25min (2.5x h_plan=10min)`

---

## 3. Modelo do Grau de Confiança e Valores Alteráveis

A confiança analítica ($\mathcal{C} \in [0.00, 1.00]$) é calculada por:

$$\mathcal{C} = \min\left(1.00, \; \mathcal{C}_{\text{base}} \times \Phi(N) \times \Psi_{\text{magnitude}} \times \prod (1 - \mathcal{P}_k)\right)$$

### Parâmetros de Confiança Alteráveis no JSON:
1. **Bases por Evento**:
   - `comboio.confianca.base`: `0.85`
   - `buraco.confianca.base`: `0.82`
   - `desvio.confianca.base`: `0.80`
   - `atraso.confianca.base`: `0.78`
   - `viagem_nao_saiu.confianca.base`: `0.82`
2. **Persistência Amostral ($\Phi(N) = 1.0 - e^{-k \cdot N}$)**:
   - `qualidade_sinal_e_penalidades.taxa_persistencia_k`: `0.6`
3. **Penalidades de Integridade (`DADOS.md`)**:
   - `penalidade_relogio_descalibrado`: `0.30` (se $|\text{datetime} - \text{minuto\_utc}| > 120\text{ s}$)
   - `penalidade_sem_shape_gtfs`: `0.20` (veículo sem shape no GTFS)
   - `latencia_tolerancia_sec`: `180` segundos
   - `penalidade_latencia_por_minuto`: `0.08` por minuto de defasagem
4. **Limites Gerais**:
   - `limite_inferior_geral`: `0.40`
   - `limite_superior_geral`: `0.98`

---

## 4. Políticas de Triagem e Envio ao Público (Nível 3)

Configuradas para cada tipo de evento:

| Evento | `politica_envio_publico` | `min_confianca_avisar` | Racional da Decisão |
| :--- | :--- | :--- | :--- |
| **Buraco** | `avisar` | `0.65` | Impacta espera do passageiro; se confiança $\ge 0.65$, envia texto sugerido com previsão. |
| **Desvio** | `avisar` | `0.70` | Alerta passageiros de que paradas intermediárias não serão atendidas. |
| **Atraso** | `avisar` | `0.70` | Notifica passageiros no corredor sobre tempo de viagem estendido. |
| **Viagem não saiu** | `avisar` | `0.70` | Alerta passageiros na origem sobre atraso na próxima partida. |
| **Comboio** | `nao_avisar` | `0.90` | Ocorrência mantida para fiscalização do CCO; não reduz o tempo de espera do usuário. |
