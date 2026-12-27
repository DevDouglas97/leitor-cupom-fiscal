# Leitor de Cupom Fiscal

Aplicativo web que lê o QR Code de um cupom fiscal (NFC-e), lista os produtos
da compra, analisa os gastos por mês e por mercado e controla uma dispensa
virtual que gera a lista de compras automaticamente.

Feito para resolver um problema real: saber para onde vai o dinheiro do
mercado sem digitar nota por nota — e não deixar faltar item em casa.

## O que ele faz

- **Leitura do cupom:** QR Code pela câmera (BarcodeDetector nativo, com jsQR
  de reserva), por foto da galeria, colando o link do QR Code ou digitando a
  chave de 44 dígitos
- **Decodificação da chave:** UF, CNPJ, mês/ano, modelo, série, número e
  validação do dígito verificador (módulo 11), tudo local, sem internet
- **Consulta no RS:** link do portal SVRS pré-configurado
  (`dfe-portal.svrs.rs.gov.br/Dfe/QrCodeNFce?p=...`), montado a partir do
  conteúdo do QR Code
- **Histórico:** cupons agrupados por mês, com total e número de compras,
  filtros por mercado e por mês, busca por loja ou produto — sem duplicar a
  mesma chave
- **Análise de gastos:** gasto por mês, variação mês a mês em R$ e %, ranking
  de mercados pelo ticket médio, mesmo produto comparado entre mercados com o
  mais barato destacado, gasto por categoria
- **Dispensa virtual:** depois de ler o cupom, você marca os produtos que
  entram na dispensa; dá baixa com “Usei” e repõe com “Repus”. Quando um
  produto zera ou fica abaixo do mínimo, ele entra sozinho na lista de
  compras

## Como rodar

```bash
npm install
npm run build
npm start
```

Abra `http://localhost:3000`. Os dados ficam em arquivos JSON locais
(`data/receipts.json`, `data/pantry.json` e `data/shopping.json`), criados na
primeira execução — nada sai da sua máquina.

## Estrutura

```
package.json          scripts e dependências
tsconfig.json         configuração do TypeScript
src/chave.ts          decodificação e validação da chave de 44 dígitos
src/store.ts          armazenamento em JSON + dispensa + lista de compras
src/server.ts         back-end Express: consult, receipts, pantry, shopping, analysis
public/index.html     telas: Escanear / Histórico / Análise / Dispensa
public/styles.css     visual bege claro, botões grandes (uso no celular)
public/app.js         câmera, jsQR, histórico, análise, dispensa e lista
```

## API

| Ação | O que faz |
| --- | --- |
| `POST /api/consult` | Decodifica a chave/link, valida o DV, devolve a URL de consulta (RS) |
| `POST /api/receipts` | Salva cupom com itens, calcula o total, rejeita chave duplicada |
| `GET /api/receipts` | Lista os cupons, do mais recente ao mais antigo |
| `DELETE /api/receipts/:chave` | Apaga um cupom e os itens dele |
| `GET /api/pantry` | Lista a dispensa com saldos |
| `POST /api/pantry/add` | Adiciona um produto à dispensa |
| `POST /api/pantry/:id/consume` | Dá baixa (“Usei”) e gera item na lista se ficar abaixo do mínimo |
| `POST /api/pantry/:id/restock` | Repõe (“Repus”) e tira o item automático da lista |
| `GET /api/shopping` | Lista de compras (automáticos + manuais) |
| `POST /api/shopping` | Adiciona item manual à lista |
| `GET /api/analysis` | Comparação mês a mês, ranking de mercados, mesmo produto por mercado |

## Limitações honestas

- A consulta automática dos itens depende do portal da UF. No RS, o portal
  SVRS devolve a nota a partir do link do QR Code; quando o portal bloqueia
  (login gov.br, por exemplo), os itens são conferidos e lançados a partir do
  cupom impresso — nenhum item é inventado.
- A consulta hoje é uma única tentativa com timeout. Retry com backoff só faz
  sentido para erro transitório (timeout, rede, HTTP 5xx); bloqueio por login
  não entra em retry.
- Armazenamento em JSON local: ótimo para uso pessoal e estudo, não é um
  banco multiusuário.

## Tecnologias

TypeScript, Node.js, Express, HTML, CSS e JavaScript. Sem framework no
front-end, de propósito: o objetivo era um app leve, que abre rápido no
celular e é fácil de manter.

## Licença

MIT
