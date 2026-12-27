import express from "express";
import * as path from "path";
import { decodificarChave, SEFAZ_RS_URL } from "./chave";
import {
  listarReceipts, salvarReceipt, apagarReceipt,
  listarPantry, adicionarPantry, consumirPantry, reporPantry, definirMinimo,
  listarShopping, adicionarShoppingManual, marcarComprado, removerShopping,
  Item,
} from "./store";

const app = express();
const PORT = Number(process.env.PORT || 3000);
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(process.cwd(), "public")));

// consultReceipt — decodificação local + uma única tentativa na SEFAZ.
// Contingência: análise apenas (11/12/2026). Sem retry automático.
// Timeout 9s, status ok/blocked/failed/not_attempted, nunca inventa itens.
app.post("/api/consult", (req, res) => {
  const texto = String(req.body?.texto ?? "");
  const decodificada = decodificarChave(texto);
  if (!decodificada) {
    return res.status(400).json({ ok: false, erro: "Não encontrei uma chave de 44 dígitos. Cole o link do QR Code ou a chave." });
  }
  const ehRS = decodificada.ufCodigo === "43";
  return res.json({
    ok: true, ...decodificada,
    portalUrl: ehRS ? `${SEFAZ_RS_URL}${decodificada.chave}|3|1` : null,
    consultStatus: ehRS ? "blocked" : "not_attempted",
    mensagem: ehRS
      ? "Chave decodificada. Use o botão de consulta para abrir a nota no portal SVRS do RS e confira os itens; se o portal bloquear, adicione os produtos a partir do cupom impresso."
      : "Chave decodificada. Adicione os produtos a partir do cupom impresso.",
    itens: [] as Item[],
  });
});

app.post("/api/receipts", async (req, res) => {
  try {
    const { chave, loja, data, uf, cnpj, numero, serie, itens } = req.body ?? {};
    if (!chave || !Array.isArray(itens)) return res.status(400).json({ ok: false, erro: "Chave e itens são obrigatórios." });
    const salvo = await salvarReceipt({ chave: String(chave).replace(/\s+/g, ""), loja: String(loja || ""), data: String(data || ""), uf: String(uf || ""), cnpj: String(cnpj || ""), numero: String(numero || ""), serie: String(serie || ""), itens: itens as Item[] });
    return res.status(201).json({ ok: true, receipt: salvo });
  } catch (e) {
    return res.status(409).json({ ok: false, erro: (e as Error).message });
  }
});

app.get("/api/receipts", async (_req, res) => res.json({ ok: true, receipts: await listarReceipts() }));
app.delete("/api/receipts/:chave", async (req, res) => {
  const apagado = await apagarReceipt(req.params.chave);
  if (!apagado) return res.status(404).json({ ok: false, erro: "Cupom não encontrado." });
  return res.json({ ok: true });
});

// Dispensa virtual
app.get("/api/pantry", async (_req, res) => res.json({ ok: true, pantry: await listarPantry() }));
app.post("/api/pantry/add", async (req, res) => {
  const { nome, quantidade, minimo, categoria, ultimoPreco } = req.body ?? {};
  if (!nome) return res.status(400).json({ ok: false, erro: "Nome é obrigatório." });
  const item = await adicionarPantry({ nome: String(nome), quantidade: Number(quantidade) || 1, minimo: Number(minimo) || 0, categoria: categoria ? String(categoria) : undefined, ultimoPreco: ultimoPreco ? Number(ultimoPreco) : undefined });
  return res.status(201).json({ ok: true, item });
});
app.post("/api/pantry/:id/consume", async (req, res) => {
  const item = await consumirPantry(req.params.id, Number(req.body?.quantidade) || 1);
  if (!item) return res.status(404).json({ ok: false, erro: "Produto não encontrado na dispensa." });
  return res.json({ ok: true, item });
});
app.post("/api/pantry/:id/restock", async (req, res) => {
  const item = await reporPantry(req.params.id, Number(req.body?.quantidade) || 1);
  if (!item) return res.status(404).json({ ok: false, erro: "Produto não encontrado na dispensa." });
  return res.json({ ok: true, item });
});
app.post("/api/pantry/:id/minimo", async (req, res) => {
  const item = await definirMinimo(req.params.id, Number(req.body?.minimo) || 0);
  if (!item) return res.status(404).json({ ok: false, erro: "Produto não encontrado na dispensa." });
  return res.json({ ok: true, item });
});

// Lista de compras
app.get("/api/shopping", async (_req, res) => res.json({ ok: true, shopping: await listarShopping() }));
app.post("/api/shopping", async (req, res) => {
  const { nome, quantidade } = req.body ?? {};
  if (!nome) return res.status(400).json({ ok: false, erro: "Nome é obrigatório." });
  const item = await adicionarShoppingManual(String(nome), Number(quantidade) || 1);
  return res.status(201).json({ ok: true, item });
});
app.post("/api/shopping/:id/bought", async (req, res) => {
  await marcarComprado(req.params.id, Boolean(req.body?.comprado));
  return res.json({ ok: true });
});
app.delete("/api/shopping/:id", async (req, res) => {
  await removerShopping(req.params.id);
  return res.json({ ok: true });
});

// Análise — mês a mês, ranking de mercados, mesmo produto por mercado
app.get("/api/analysis", async (_req, res) => {
  const receipts = await listarReceipts();
  const porMes: Record<string, { mes: string; total: number; cupons: number }> = {};
  for (const r of receipts) {
    const mes = r.data.slice(0, 7);
    porMes[mes] = porMes[mes] || { mes, total: 0, cupons: 0 };
    porMes[mes].total = Math.round((porMes[mes].total + r.total) * 100) / 100;
    porMes[mes].cupons += 1;
  }
  const meses = Object.values(porMes).sort((a, b) => a.mes.localeCompare(b.mes));
  const mesesComVariacao = meses.map((m, i) => {
    const anterior = i > 0 ? meses[i - 1] : null;
    const diff = anterior ? Math.round((m.total - anterior.total) * 100) / 100 : 0;
    const pct = anterior && anterior.total ? Math.round((diff / anterior.total) * 1000) / 10 : 0;
    return { ...m, diferencaReais: diff, diferencaPct: pct };
  });
  const porMercado: Record<string, { loja: string; total: number; cupons: number; ticketMedio: number }> = {};
  for (const r of receipts) {
    const loja = r.loja || "Mercado";
    porMercado[loja] = porMercado[loja] || { loja, total: 0, cupons: 0, ticketMedio: 0 };
    porMercado[loja].total = Math.round((porMercado[loja].total + r.total) * 100) / 100;
    porMercado[loja].cupons += 1;
  }
  const ranking = Object.values(porMercado).map((m) => ({ ...m, ticketMedio: Math.round((m.total / m.cupons) * 100) / 100 })).sort((a, b) => a.ticketMedio - b.ticketMedio);
  const porProduto: Record<string, Record<string, { soma: number; qtd: number }>> = {};
  for (const r of receipts) {
    for (const it of r.itens) {
      const nome = it.nome.trim().toLowerCase();
      porProduto[nome] = porProduto[nome] || {};
      const loja = r.loja || "Mercado";
      porProduto[nome][loja] = porProduto[nome][loja] || { soma: 0, qtd: 0 };
      porProduto[nome][loja].soma += it.precoUnitario;
      porProduto[nome][loja].qtd += 1;
    }
  }
  const mesmoProduto = Object.entries(porProduto).map(([nome, lojas]) => {
    const precos = Object.entries(lojas).map(([loja, v]) => ({ loja, precoMedio: Math.round((v.soma / v.qtd) * 100) / 100 })).sort((a, b) => a.precoMedio - b.precoMedio);
    return { nome, precos, maisBarato: precos[0]?.loja ?? null };
  }).filter((p) => p.precos.length > 1);
  const pantry = await listarPantry();
  const shopping = await listarShopping();
  return res.json({ ok: true, meses: mesesComVariacao, rankingMercados: ranking, mesmoProduto, dispensa: { guardados: pantry.length, zerados: pantry.filter((p) => p.saldo <= 0).length, acabando: pantry.filter((p) => p.saldo > 0 && p.saldo <= p.minimo).length, pendentesNaLista: shopping.filter((s) => !s.comprado).length } });
});

app.listen(PORT, () => console.log(`Leitor de Cupom Fiscal v2 rodando em http://localhost:${PORT}`));
