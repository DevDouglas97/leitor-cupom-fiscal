// v2 — front-end: câmera, foto da galeria, consulta, histórico por mês,
// análise com comparações, dispensa virtual e lista de compras automática.
const $ = (id) => document.getElementById(id);
const BRL = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
let stream = null, scanning = false, track = null, lanternaOn = false;
let atual = null;
let itens = [];

document.querySelectorAll(".tabs button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    $("tab-" + b.dataset.tab).classList.add("active");
    if (b.dataset.tab === "historico") carregarHistorico();
    if (b.dataset.tab === "analise") carregarAnalise();
    if (b.dataset.tab === "dispensa") carregarDispensa();
  };
});

function mostrarAviso(msg) { const el = $("aviso"); el.textContent = msg; el.classList.remove("hidden"); }

async function decodificarImagem(img) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const tentativas = [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.15, y: 0.15, w: 0.7, h: 0.7 }, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }];
  if ("BarcodeDetector" in window) {
    try { const detector = new BarcodeDetector({ formats: ["qr_code"] }); const codes = await detector.detect(img); if (codes.length) return codes[0].rawValue; } catch (e) {}
  }
  for (const t of tentativas) {
    const sw = Math.floor(img.naturalWidth * t.w) || img.videoWidth;
    const sh = Math.floor(img.naturalHeight * t.h) || img.videoHeight;
    canvas.width = sw; canvas.height = sh;
    ctx.drawImage(img, img.naturalWidth * t.x, img.naturalHeight * t.y, sw, sh, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh);
    const code = jsQR(data.data, sw, sh, { inversionAttempts: "attemptBoth" });
    if (code) return code.data;
  }
  return null;
}

async function loopCamera() {
  if (!scanning) return;
  const video = $("video");
  if (video.readyState === video.HAVE_ENOUGH_DATA) {
    const texto = await decodificarImagem(video);
    if (texto) { pararCamera(); $("textoChave").value = texto; consultar(texto); return; }
  }
  requestAnimationFrame(loopCamera);
}
async function ligarCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const video = $("video"); video.srcObject = stream; await video.play();
    track = stream.getVideoTracks()[0];
    if (track.getCapabilities && track.getCapabilities().torch) $("btnLanterna").classList.remove("hidden");
    scanning = true; loopCamera();
  } catch (e) { alert("Não consegui abrir a câmera: " + e.message); }
}
function pararCamera() { scanning = false; if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; }
$("btnCamera").onclick = ligarCamera;
$("btnLanterna").onclick = async () => { if (!track) return; lanternaOn = !lanternaOn; try { await track.applyConstraints({ advanced: [{ torch: lanternaOn }] }); } catch (e) { alert("Lanterna não disponível neste aparelho."); } };
function lerArquivo(input, cb) { const file = input.files && input.files[0]; if (!file) return; const img = new Image(); img.onload = async () => { const texto = await decodificarImagem(img); cb(texto); }; img.src = URL.createObjectURL(file); }
$("btnFoto").onclick = () => $("inputFoto").click();
$("btnGaleria").onclick = () => $("inputGaleria").click();
$("inputFoto").onchange = (e) => lerArquivo(e.target, (t) => t ? ($("textoChave").value = t, consultar(t)) : alert("Não consegui ler o QR Code dessa foto. Tente aproximar e com mais luz, ou cole a chave."));
$("inputGaleria").onchange = (e) => lerArquivo(e.target, (t) => t ? ($("textoChave").value = t, consultar(t)) : alert("Não consegui ler o QR Code dessa foto. Tente outra foto ou cole a chave."));

async function consultar(texto) {
  const res = await fetch("/api/consult", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto }) });
  const data = await res.json();
  if (!data.ok) { alert(data.erro); return; }
  atual = data; itens = [];
  mostrarAviso(data.mensagem);
  $("dados").innerHTML = `<dt>CNPJ do emissor</dt><dd>${data.cnpjFormatado}</dd><dt>UF</dt><dd>${data.ufNome}</dd><dt>Nota nº</dt><dd>${data.numero} · série ${data.serie}</dd><dt>Dígito verificador</dt><dd>${data.digitoValido ? "válido ✓" : "inválido"}</dd><dt>Chave de acesso</dt><dd>${data.chave}</dd>`;
  const link = $("linkSefaz");
  if (data.portalUrl) { link.href = data.portalUrl; link.classList.remove("hidden"); } else link.classList.add("hidden");
  $("dataCompra").value = data.anoMes ? `20${data.anoMes.slice(0, 2)}-${data.anoMes.slice(2)}-01` : "";
  $("resultado").classList.remove("hidden");
  renderItens();
}
$("btnConsultar").onclick = () => consultar($("textoChave").value);

function renderItens() {
  $("listaItens").innerHTML = itens.map((it, i) => `<li>${it.nome} — ${it.quantidade} x ${BRL(it.precoUnitario)} = ${BRL(it.quantidade * it.precoUnitario)} ${it.guardarNaDispensa ? "· 📦 dispensa" : ""} <button onclick="removerItem(${i})">x</button></li>`).join("");
  $("semItens").style.display = itens.length ? "none" : "block";
  $("totalAtual").textContent = BRL(itens.reduce((s, it) => s + it.quantidade * it.precoUnitario, 0));
}
window.removerItem = (i) => { itens.splice(i, 1); renderItens(); };
$("btnAddItem").onclick = () => {
  const nome = $("itemNome").value.trim(); const preco = Number($("itemPreco").value);
  if (!nome || !preco) { alert("Informe o nome e o preço do produto."); return; }
  itens.push({ nome, quantidade: Number($("itemQtd").value) || 1, precoUnitario: preco, categoria: $("itemCat").value.trim() || "Outros", minimo: Number($("itemMinimo").value) || 0, guardarNaDispensa: $("itemGuardar").checked });
  $("itemNome").value = ""; $("itemPreco").value = ""; $("itemCat").value = ""; $("itemGuardar").checked = false;
  renderItens();
};
$("btnSalvar").onclick = async () => {
  if (!atual) return;
  if (!itens.length) { alert("Adicione ao menos um item do cupom impresso."); return; }
  const res = await fetch("/api/receipts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chave: atual.chave, loja: $("loja").value, data: $("dataCompra").value, uf: atual.ufNome, cnpj: atual.cnpjFormatado, numero: atual.numero, serie: atual.serie, itens }) });
  const data = await res.json();
  if (!data.ok) { alert(data.erro); return; }
  alert("Cupom salvo! Total " + BRL(data.receipt.total));
  carregarHistorico();
};

async function carregarHistorico() {
  const res = await fetch("/api/receipts"); const data = await res.json();
  let lista = data.receipts;
  const loja = $("filtroLoja").value.trim().toLowerCase();
  const mes = $("filtroMes").value;
  const busca = $("buscaHistorico").value.trim().toLowerCase();
  if (loja) lista = lista.filter((r) => (r.loja || "").toLowerCase().includes(loja));
  if (mes) lista = lista.filter((r) => r.data.startsWith(mes));
  if (busca) lista = lista.filter((r) => (r.loja || "").toLowerCase().includes(busca) || r.itens.some((it) => it.nome.toLowerCase().includes(busca)));
  const porMes = {};
  lista.forEach((r) => { const m = r.data.slice(0, 7); porMes[m] = porMes[m] || []; porMes[m].push(r); });
  $("historico").innerHTML = Object.keys(porMes).length ? Object.entries(porMes).sort((a, b) => b[0].localeCompare(a[0])).map(([m, rs]) => {
    const total = rs.reduce((s, r) => s + r.total, 0);
    return `<h3>${m} — ${rs.length} compras · ${BRL(total)}</h3>` + rs.map((r) => `<div><strong>${r.loja || "Mercado"}</strong> — ${r.data} — <strong>${BRL(r.total)}</strong><br>${r.itens.map((it) => `${it.nome} (${it.quantidade} x ${BRL(it.precoUnitario)}) <button onclick="paraDispensa('${it.nome.replace(/'/g, "")}', ${it.quantidade}, '${(it.categoria || "").replace(/'/g, "")}', ${it.precoUnitario})">Adicionar à dispensa</button>`).join("<br>")}<br><button onclick="apagar('${r.chave}')">Apagar</button></div><hr>`).join("");
  }).join("") : "Nenhum cupom salvo ainda.";
}
window.apagar = async (chave) => { if (!confirm("Apagar este cupom?")) return; await fetch("/api/receipts/" + chave, { method: "DELETE" }); carregarHistorico(); };
window.paraDispensa = async (nome, qtd, cat, preco) => { await fetch("/api/pantry/add", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome, quantidade: qtd, categoria: cat, ultimoPreco: preco }) }); alert(nome + " foi para a dispensa."); };
["filtroLoja", "filtroMes", "buscaHistorico"].forEach((id) => { const el = $(id); if (el) el.oninput = carregarHistorico; });

async function carregarAnalise() {
  const res = await fetch("/api/analysis"); const d = await res.json();
  if (!d.ok) return;
  const total = d.meses.reduce((s, m) => s + m.total, 0);
  const ultimo = d.meses[d.meses.length - 1];
  const penultimo = d.meses[d.meses.length - 2];
  $("analise").innerHTML = `
    <p>Cupons e gasto total: <strong>${BRL(total)}</strong></p>
    ${ultimo && penultimo ? `<h3>Suas compras ficaram mais caras ou mais baratas?</h3><p>${ultimo.mes} vs ${penultimo.mes}: <strong>${ultimo.diferencaReais >= 0 ? "+" : ""}${BRL(ultimo.diferencaReais)} (${ultimo.diferencaPct}%)</strong> — ${ultimo.diferencaReais <= 0 ? "ficou mais barato" : "ficou mais caro"}</p>` : "<p>Salve cupons de 2 meses diferentes para comparar se ficou mais caro ou mais barato.</p>"}
    <h3>Gasto por mês</h3>${d.meses.map((m) => `<div>${m.mes} — ${BRL(m.total)} · ${m.cupons} compras · variação ${m.diferencaPct}%</div>`).join("") || "Sem dados."}
    <h3>Mercados: do mais barato ao mais caro</h3>${d.rankingMercados.map((m) => `<div>${m.loja} — ticket médio ${BRL(m.ticketMedio)} · total ${BRL(m.total)} · ${m.cupons} compras</div>`).join("") || "Salve cupons de 2 mercados para ver o ranking."}
    <h3>Mesmo produto, preços por mercado</h3>${d.mesmoProduto.map((p) => `<div><strong>${p.nome}</strong> — mais barato em ${p.maisBarato}: ${p.precos.map((x) => `${x.loja} ${BRL(x.precoMedio)}`).join(" · ")}</div>`).join("") || "Sem produto repetido em mercados diferentes ainda."}
    <h3>Dispensa virtual</h3><p>${d.dispensa.guardados} produtos guardados · ${d.dispensa.zerados} zerados · ${d.dispensa.acabando} acabando · ${d.dispensa.pendentesNaLista} pendentes na lista de compras</p>`;
}

async function carregarDispensa() {
  const res = await fetch("/api/pantry"); const d = await res.json();
  const lista = d.pantry || [];
  const zerados = lista.filter((p) => p.saldo <= 0).length;
  $("resumoDispensa").textContent = `${lista.length} produtos · ${zerados} zerados`;
  $("dispensa").innerHTML = lista.length ? lista.map((p) => {
    const selo = p.saldo <= 0 ? '<span class="selo zerado">acabou</span>' : (p.saldo <= p.minimo ? '<span class="selo alerta">acabando</span>' : '<span class="selo ok">em estoque</span>');
    return `<div><strong>${p.nome}</strong> ${selo}<br>Saldo: ${p.saldo} · Mínimo: ${p.minimo}<br><button onclick="usar('${p.id}')">Usei</button> <button onclick="repor('${p.id}')">Repus</button> <label>Mínimo <input type="number" value="${p.minimo}" onchange="setMinimo('${p.id}', this.value)" style="width:80px"></label></div><hr>`;
  }).join("") : "Dispensa vazia. Marque produtos na conferência do cupom.";
  const res2 = await fetch("/api/shopping"); const d2 = await res2.json();
  const shop = d2.shopping || [];
  $("listaCompras").innerHTML = shop.length ? shop.map((s) => `<div>${s.comprado ? "✅ " : ""}${s.nome} — ${s.quantidade} ${s.automatico ? "(automático)" : ""} <button onclick="comprado('${s.id}', ${!s.comprado})">${s.comprado ? "Desmarcar" : "Marcar como comprado"}</button> <button onclick="removerLista('${s.id}')">Remover</button></div>`).join("") : "Nada na lista de compras.";
}
window.usar = async (id) => { await fetch("/api/pantry/" + id + "/consume", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quantidade: 1 }) }); carregarDispensa(); };
window.repor = async (id) => { await fetch("/api/pantry/" + id + "/restock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quantidade: 1 }) }); carregarDispensa(); };
window.setMinimo = async (id, v) => { await fetch("/api/pantry/" + id + "/minimo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ minimo: Number(v) || 0 }) }); carregarDispensa(); };
window.comprado = async (id, v) => { await fetch("/api/shopping/" + id + "/bought", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ comprado: v }) }); carregarDispensa(); };
window.removerLista = async (id) => { await fetch("/api/shopping/" + id, { method: "DELETE" }); carregarDispensa(); };
$("btnAddLista").onclick = async () => {
  const nome = $("novoListaNome").value.trim(); if (!nome) return;
  await fetch("/api/shopping", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome, quantidade: Number($("novoListaQtd").value) || 1 }) });
  $("novoListaNome").value = ""; carregarDispensa();
};
carregarHistorico();
