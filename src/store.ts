import { promises as fs } from "fs";
import * as path from "path";

export interface Item {
  nome: string;
  quantidade: number;
  precoUnitario: number;
  categoria?: string;
  guardarNaDispensa?: boolean;
  minimo?: number;
}

export interface Receipt {
  chave: string;
  loja: string;
  data: string;
  uf: string;
  cnpj: string;
  numero: string;
  serie: string;
  itens: Item[];
  total: number;
  criadoEm: string;
}

export interface PantryItem {
  id: string;
  nome: string;
  saldo: number;
  unidade: string;
  minimo: number;
  categoria?: string;
  ultimoPreco?: number;
  atualizadoEm: string;
}

export interface PantryMovement {
  id: string;
  pantryId: string;
  tipo: "entrada" | "uso" | "reposicao";
  quantidade: number;
  data: string;
}

export interface ShoppingItem {
  id: string;
  nome: string;
  quantidade: number;
  automatico: boolean;
  pantryId?: string;
  comprado: boolean;
  criadoEm: string;
}

const DATA_DIR = path.join(process.cwd(), "data");
const RECEIPTS_FILE = path.join(DATA_DIR, "receipts.json");
const PANTRY_FILE = path.join(DATA_DIR, "pantry.json");
const SHOPPING_FILE = path.join(DATA_DIR, "shopping.json");
const MOVEMENTS_FILE = path.join(DATA_DIR, "pantry_movements.json");

function id(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function ler<T>(file: string, padrao: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, "utf-8")) as T;
  } catch {
    return padrao;
  }
}
async function salvar(file: string, dados: unknown): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(file, JSON.stringify(dados, null, 2), "utf-8");
}

export function calcularTotal(itens: Item[]): number {
  const total = itens.reduce((s, it) => s + it.quantidade * it.precoUnitario, 0);
  return Math.round(total * 100) / 100;
}

export async function listarReceipts(): Promise<Receipt[]> {
  const lista = await ler<Receipt[]>(RECEIPTS_FILE, []);
  return lista.sort((a, b) => b.data.localeCompare(a.data));
}

export async function salvarReceipt(receipt: Omit<Receipt, "total" | "criadoEm">): Promise<Receipt> {
  const lista = await listarReceipts();
  if (lista.some((r) => r.chave === receipt.chave)) {
    throw new Error("Chave já salva: este cupom já está no histórico.");
  }
  const completo: Receipt = { ...receipt, total: calcularTotal(receipt.itens), criadoEm: new Date().toISOString() };
  await salvar(RECEIPTS_FILE, [...lista, completo]);
  // Itens marcados entram na dispensa.
  for (const item of receipt.itens) {
    if (item.guardarNaDispensa) {
      await adicionarPantry({ nome: item.nome, quantidade: item.quantidade, minimo: item.minimo ?? 0, categoria: item.categoria, ultimoPreco: item.precoUnitario });
    }
  }
  return completo;
}

export async function apagarReceipt(chave: string): Promise<boolean> {
  const lista = await listarReceipts();
  const restante = lista.filter((r) => r.chave !== chave);
  if (restante.length === lista.length) return false;
  await salvar(RECEIPTS_FILE, restante);
  return true;
}

// --- Dispensa virtual ---
export async function listarPantry(): Promise<PantryItem[]> {
  return ler<PantryItem[]>(PANTRY_FILE, []);
}

export async function adicionarPantry(dados: { nome: string; quantidade: number; minimo?: number; categoria?: string; ultimoPreco?: number }): Promise<PantryItem> {
  const lista = await listarPantry();
  const nomeNorm = dados.nome.trim().toLowerCase();
  const existente = lista.find((p) => p.nome.trim().toLowerCase() === nomeNorm);
  if (existente) {
    existente.saldo = Math.round((existente.saldo + dados.quantidade) * 1000) / 1000;
    if (dados.minimo) existente.minimo = dados.minimo;
    if (dados.ultimoPreco) existente.ultimoPreco = dados.ultimoPreco;
    existente.atualizadoEm = new Date().toISOString();
    await salvar(PANTRY_FILE, lista);
    await registrarMovimento(existente.id, "entrada", dados.quantidade);
    await sincronizarLista(existente);
    return existente;
  }
  const novo: PantryItem = { id: id(), nome: dados.nome.trim(), saldo: dados.quantidade, unidade: "un", minimo: dados.minimo ?? 0, categoria: dados.categoria, ultimoPreco: dados.ultimoPreco, atualizadoEm: new Date().toISOString() };
  await salvar(PANTRY_FILE, [...lista, novo]);
  await registrarMovimento(novo.id, "entrada", dados.quantidade);
  await sincronizarLista(novo);
  return novo;
}

async function registrarMovimento(pantryId: string, tipo: PantryMovement["tipo"], quantidade: number): Promise<void> {
  const lista = await ler<PantryMovement[]>(MOVEMENTS_FILE, []);
  lista.push({ id: id(), pantryId, tipo, quantidade, data: new Date().toISOString() });
  await salvar(MOVEMENTS_FILE, lista);
}

export async function consumirPantry(pantryId: string, quantidade = 1): Promise<PantryItem | null> {
  const lista = await listarPantry();
  const item = lista.find((p) => p.id === pantryId);
  if (!item) return null;
  item.saldo = Math.max(0, Math.round((item.saldo - quantidade) * 1000) / 1000);
  item.atualizadoEm = new Date().toISOString();
  await salvar(PANTRY_FILE, lista);
  await registrarMovimento(item.id, "uso", quantidade);
  await sincronizarLista(item);
  return item;
}

export async function reporPantry(pantryId: string, quantidade = 1): Promise<PantryItem | null> {
  const lista = await listarPantry();
  const item = lista.find((p) => p.id === pantryId);
  if (!item) return null;
  item.saldo = Math.round((item.saldo + quantidade) * 1000) / 1000;
  item.atualizadoEm = new Date().toISOString();
  await salvar(PANTRY_FILE, lista);
  await registrarMovimento(item.id, "reposicao", quantidade);
  await sincronizarLista(item);
  return item;
}

export async function definirMinimo(pantryId: string, minimo: number): Promise<PantryItem | null> {
  const lista = await listarPantry();
  const item = lista.find((p) => p.id === pantryId);
  if (!item) return null;
  item.minimo = minimo;
  await salvar(PANTRY_FILE, lista);
  await sincronizarLista(item);
  return item;
}

// --- Lista de compras automática ---
export async function listarShopping(): Promise<ShoppingItem[]> {
  return ler<ShoppingItem[]>(SHOPPING_FILE, []);
}

async function sincronizarLista(pantry: PantryItem): Promise<void> {
  const lista = await listarShopping();
  const existente = lista.find((s) => s.pantryId === pantry.id && s.automatico && !s.comprado);
  const precisa = pantry.saldo <= pantry.minimo;
  if (precisa && !existente) {
    const qtd = pantry.minimo > 0 ? Math.max(1, pantry.minimo - pantry.saldo) : 1;
    lista.push({ id: id(), nome: pantry.nome, quantidade: qtd, automatico: true, pantryId: pantry.id, comprado: false, criadoEm: new Date().toISOString() });
    await salvar(SHOPPING_FILE, lista);
  } else if (!precisa && existente) {
    await salvar(SHOPPING_FILE, lista.filter((s) => s.id !== existente.id));
  }
}

export async function adicionarShoppingManual(nome: string, quantidade = 1): Promise<ShoppingItem> {
  const lista = await listarShopping();
  const novo: ShoppingItem = { id: id(), nome: nome.trim(), quantidade, automatico: false, comprado: false, criadoEm: new Date().toISOString() };
  await salvar(SHOPPING_FILE, [...lista, novo]);
  return novo;
}

export async function marcarComprado(shoppingId: string, comprado: boolean): Promise<void> {
  const lista = await listarShopping();
  const item = lista.find((s) => s.id === shoppingId);
  if (!item) return;
  item.comprado = comprado;
  await salvar(SHOPPING_FILE, lista);
}

export async function removerShopping(shoppingId: string): Promise<void> {
  const lista = await listarShopping();
  await salvar(SHOPPING_FILE, lista.filter((s) => s.id !== shoppingId));
}
