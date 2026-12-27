// Decodificação da chave de acesso da NFC-e (44 dígitos).
// Estrutura: UF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9)
//            tipo emissão(1) código numérico(8) DV(1)

export const SEFAZ_RS_URL =
  "https://dfe-portal.svrs.rs.gov.br/Dfe/QrCodeNFce?p=";

const UF_NOMES: Record<string, string> = {
  "11": "Rondônia", "12": "Acre", "13": "Amazonas", "14": "Roraima",
  "15": "Pará", "16": "Amapá", "17": "Tocantins", "21": "Maranhão",
  "22": "Piauí", "23": "Ceará", "24": "Rio Grande do Norte",
  "25": "Paraíba", "26": "Pernambuco", "27": "Alagoas",
  "28": "Sergipe", "29": "Bahia", "31": "Minas Gerais",
  "32": "Espírito Santo", "33": "Rio de Janeiro", "35": "São Paulo",
  "41": "Paraná", "42": "Santa Catarina", "43": "Rio Grande do Sul",
  "50": "Mato Grosso do Sul", "51": "Mato Grosso", "52": "Goiás",
  "53": "Distrito Federal",
};

export interface ChaveDecodificada {
  chave: string;
  ufCodigo: string;
  ufNome: string;
  anoMes: string; // AAMM, ex: 2612
  cnpj: string; // 14 dígitos, sem formatação
  cnpjFormatado: string;
  modelo: string;
  serie: string;
  numero: string;
  tipoEmissao: string;
  codigoNumerico: string;
  digitoVerificador: string;
  digitoValido: boolean;
  portalUrl: string | null; // pré-configurado só para o RS (UF 43)
}

export function formatarCnpj(cnpj: string): string {
  return cnpj.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    "$1.$2.$3/$4-$5"
  );
}

/** Módulo 11 da NFC-e: pesos 2..9 da direita para a esquerda, sem o DV. */
export function calcularDigitoVerificador(chaveSemDv: string): string {
  let soma = 0;
  let peso = 2;
  for (let i = chaveSemDv.length - 1; i >= 0; i--) {
    soma += Number(chaveSemDv[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = 11 - resto;
  return dv >= 10 ? "0" : String(dv);
}

export function extrairChave(texto: string): string | null {
  if (!texto) return null;
  // Aceita link do QR Code (?p=CHAVE|...) ou a chave pura, com ou sem espaços.
  const semEspacos = texto.replace(/\s+/g, "");
  const match = semEspacos.match(/(\d{44})/);
  return match ? match[1] : null;
}

export function decodificarChave(texto: string): ChaveDecodificada | null {
  const chave = extrairChave(texto);
  if (!chave) return null;

  const ufCodigo = chave.slice(0, 2);
  const anoMes = chave.slice(2, 6);
  const cnpj = chave.slice(6, 20);
  const modelo = chave.slice(20, 22);
  const serie = chave.slice(22, 25);
  const numero = chave.slice(25, 34);
  const tipoEmissao = chave.slice(34, 35);
  const codigoNumerico = chave.slice(35, 43);
  const digitoVerificador = chave.slice(43, 44);
  const digitoValido =
    calcularDigitoVerificador(chave.slice(0, 43)) === digitoVerificador;

  return {
    chave,
    ufCodigo,
    ufNome: UF_NOMES[ufCodigo] ?? `UF ${ufCodigo}`,
    anoMes,
    cnpj,
    cnpjFormatado: formatarCnpj(cnpj),
    modelo,
    serie,
    numero: String(Number(numero)),
    tipoEmissao,
    codigoNumerico,
    digitoVerificador,
    digitoValido,
    // Link da SEFAZ pré-configurado só para o RS, igual ao impresso no cupom.
    portalUrl: ufCodigo === "43" ? `${SEFAZ_RS_URL}${chave}|3|1` : null,
  };
}
