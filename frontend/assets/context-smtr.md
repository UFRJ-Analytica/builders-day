Desafio 10: Monitor Inteligente da Mobilidade
Pergunta-chave
Como gerar e distribuir, em tempo real e em formato padronizado, informações sobre a
operação do transporte público municipal — como previsões de chegada e alterações não
planejadas — de modo a informar os usuários e subsidiar a atuação do órgão gestor?
Órgão demandante
Secretaria Municipal de Transportes (SMTR)
Descrição resumida do problema
A operação do transporte público frequentemente diverge do planejamento previsto,
com atrasos, cancelamentos e mudanças de itinerário. Essas alterações, no entanto, não
são registradas de forma estruturada nem comunicadas em tempo real aos usuários,
comprometendo a previsibilidade do sistema e dificultando a atuação da gestão pública.
A ausência de informações atualizadas também impede que os passageiros saibam
quando o próximo veículo chegará, o que agrava a incerteza, sobretudo em horários
críticos ou locais com baixa frequência.
Descrição detalhada do problema
A operação do transporte público municipal está sujeita a variações frequentes em
relação à programação planejada, causadas por fatores como congestionamentos, falhas
operacionais, mudanças viárias, clima adverso e oscilações de demanda. Essas variações
podem resultar em atrasos, viagens não realizadas, realocações de frota ou alterações de
itinerário, afetando diretamente a confiabilidade do serviço prestado à população.
Atualmente, a Secretaria Municipal de Transportes (SMTR) realiza o planejamento dos
serviços com base no padrão GTFS estático, que descreve rotas, horários, frequências e
pontos de parada previstos. A operação em campo é monitorada com base em dados de
GPS, obtidas por meio de APIs já disponíveis. No entanto, não existe um processo
automatizado que consolide essas fontes para detectar, registrar e classificar alterações
operacionais em relação ao planejado. Tampouco há uma base padronizada de alertas
que permita à gestão visualizar rapidamente o que deixou de ocorrer conforme o previsto.
Além disso, as alterações que ocorrem na operação não são comunicadas em tempo real
aos usuários, que continuam visualizando apenas os dados do planejamento original. Isso
32
SMCT/SUBEI - Anexo I - Consulta Pública “Desafio Rio 2025”
compromete a previsibilidade do sistema de transporte, especialmente em situações
críticas, como cancelamentos de viagens, mudanças de rota ou atrasos significativos.
Como resultado, o passageiro permanece sem qualquer previsibilidade real sobre a
chegada do próximo veículo, mesmo nos casos em que há rastreamento por GPS, pois
não há cálculo nem exposição pública da estimativa de chegada. Essa lacuna prejudica a
experiência do usuário, que é forçado a esperar sem saber por quanto tempo,
especialmente em locais mais afastados, turnos noturnos ou em dias de maior
variabilidade operacional.
Evidências do problema
Estima-se que cerca de 3 milhões de passageiros sejam impactados diariamente pela
falta de informações atualizadas sobre a operação, considerando todos os modos sob
regulação da SMTR (como ônibus convencionais, BRT, VLT e vans regulamentadas).
Internamente, mais de 200 servidores e colaboradores das áreas de planejamento,
fiscalização, atendimento ao público, inteligência e tecnologia da informação também
são afetados pela ausência de uma base estruturada que concentre, em tempo oportuno,
as alterações operacionais frente ao planejado.
Já houve tentativas empreendidas para solucionar este desafio? Se sim, por que
falharam?
A SMTR já possui uma API pública de dados de GPS dos veículos em operação, o que
representa um avanço importante em termos de transparência e disponibilização de
dados brutos. No entanto, não há hoje nenhuma base estruturada de informações
operacionais em tempo real, tampouco iniciativas para informar os usuários sobre
alterações não planejadas, como cancelamentos ou mudanças de itinerário.
A publicação de um feed GTFS-realtime já foi considerada internamente, inclusive com
vistas à integração com plataformas como Google Maps e Moovit. Contudo, a limitação de
equipe técnica e a necessidade de evoluir as APIs existentes para o nível de padronização
exigido têm adiado a implementação.
Atualmente, a detecção de eventos operacionais é feita em D+1 ou H+3, por meio de
apurações com base na tabela de viagens e em flags da tabela de GPS materializada no
data lakehouse. Essas flags, porém, são imprecisas e desatualizadas, não sendo
suficientes para compor uma lógica de alerta em tempo real. Os dados de GPS são
33
SMCT/SUBEI - Anexo I - Consulta Pública “Desafio Rio 2025”
materializados a cada hora, e os de viagens, duas vezes ao dia — uma frequência distante
do ideal para fins de resposta rápida.
Soluções mais automatizadas de detecção de anomalias por meio de machine learning
chegaram a ser cogitadas, mas não evoluíram. Também houve iniciativas pontuais com
foco na previsão de chegada, mas enfrentaram entraves técnicos, especialmente na
validação dos modelos e em sua integração à stack atual da Prefeitura.
Por fim, não há registro de tentativas fracassadas por barreiras contratuais, orçamentárias
ou de pessoal técnico.
Serviços ou Produtos esperados
● Módulo de geração de feeds GTFS-realtime: exibição, em tempo quase real,
informações padronizadas sobre a operação do transporte público.
○ Geração contínua e automatizada dos três componentes obrigatórios do
GTFS-realtime: Trip Updates, Vehicle Positions e Service Alerts;
○ Preferencialmente, suporte a extensão funcional para Trip Modifications, se
tecnicamente viável;
○ Atualização frequente (idealmente a cada 30 segundos), com baixa latência;
○ Inclusão de estimativas de tempo de chegada aos pontos de parada
diretamente no componente Trip Updates, com nível de precisão suficiente
para orientar o deslocamento dos passageiros e permitir integração fluida
com aplicativos de mobilidade por meio da API pública do feed
GTFS-realtime.
● Módulo de detecção e registro automatizado de eventos operacionais: identificação
e resposta à alterações não planejadas na operação.
○ Consolidação de eventos como atrasos, cancelamentos, mudanças de
itinerário e realocações;
○ Geração automatizada desses eventos com base em machine learning,
inteligência artificial ou regras de negócio predefinidas;
○ Armazenamento em base de dados estruturada e auditável, acessível à
gestão e compatível com stack moderna de dados.
● Módulo de classificação e recomendação de alertas por IA: apoio a triagem e a
priorização dos alertas gerados.
○ Análise de cada alerta gerado (preferencialmente por modelo distinto
34
SMCT/SUBEI - Anexo I - Consulta Pública “Desafio Rio 2025”
daquele que gerou o evento);
○ Estimativa de confiabilidade da detecção (grau de certeza/incerteza);
○ Sugestão sobre a conveniência ou não de comunicação ao público;
○ Avaliação automática do nível adequado de comunicação (ex: alerta genérico
ou comunicação ativa a usuários afetados).
● Interface para o Centro de Controle Operacional (CCO): acompanhamento e
validação humana dos alertas.
○ Interface web para visualização, triagem, convalidação ou rejeição dos alertas
recomendados pela IA;
○ Registro completo das decisões humanas (aceitar, rejeitar ou ajustar),
incluindo o nível de comunicação aprovado;
○ Mecanismo de retroalimentação contínua do modelo de IA, com base no
histórico de decisões humanas (aprendizado supervisionado);
○ Canal de controle para ativação seletiva dos Service Alerts públicos ou
comunicação ativa a usuários afetados;
○ Visualização de indicadores operacionais, como regularidade e pontualidade.
● Módulo de integração e interoperabilidade: conectividade com sistemas internos e
externos.
○ APIs abertas para integração com outros sistemas da Prefeitura, operadores,
apps e plataformas externas;
○ Possibilidade de envio de mensagens específicas aos usuários impactados,
com base em dados de contato existentes (ex: disparo por WhatsApp via base
da PCRJ).
Características esperadas:
● Conformidade com o padrão GTFS-realtime;
● Atualizações frequentes (idealmente a cada 30 segundos), com baixa latência;
● Alta confiabilidade da solução;
● Interface amigável para técnicos da administração pública.
Expectativas quanto à experiência dos usuários:
● Para o cidadão: acesso a informações confiáveis, atualizadas e compreensíveis sobre
alterações no serviço de transporte, com previsibilidade e transparência. A API