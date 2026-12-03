// Leitura de planilhas exportadas do TikTok Shop (Seller Center / Estúdio).
// Os nomes de coluna variam por idioma e versão do relatório, então cada
// métrica aceita vários nomes; o vídeo é identificado pelo ID ou pelo link.

export type MetricRow = {
  videoId: string;
  day: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  product_clicks: number;
  orders: number;
  gmv_brl: number;
};

export type ParsedMetrics = {
  rows: MetricRow[];
  columns: Partial<Record<keyof MetricRow, string>>;
  skipped: number;
  errors: string[];
};

const aliases: Record<keyof MetricRow, string[]> = {
  videoId: ["video id", "id do video", "id video", "video link", "link do video", "url do video", "video url", "link", "video"],
  day: ["date", "data", "dia", "day"],
  views: ["video views", "views", "visualizacoes do video", "visualizacoes", "reproducoes", "vv"],
  likes: ["likes", "curtidas"],
  comments: ["comments", "comentarios"],
  shares: ["shares", "compartilhamentos"],
  product_clicks: ["product clicks", "cliques no produto", "cliques em produtos", "cliques do produto", "cliques"],
  orders: ["orders", "sku orders", "pedidos de sku", "pedidos", "items sold", "itens vendidos", "vendas"],
  gmv_brl: ["gmv", "gross merchandise value", "valor bruto da mercadoria", "receita", "revenue", "faturamento"],
};

export function normalizeHeader(value: string) {
  return value
    .replace(/^﻿/, "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** CSV com vírgula, ponto e vírgula ou tab; aspas duplas; BOM do Excel. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.slice(0, clean.search(/\r?\n/) === -1 ? clean.length : clean.search(/\r?\n/));
  const delimiter = [";", "\t", ","].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

/** Aceita 1.234,56 / 1,234.56 / R$ 49,90 / 1,2 mil / 3.4K / 12%. */
export function parseNumber(raw: string) {
  let value = raw.trim().toLowerCase().replace(/r\$|\s|%/g, "");
  if (!value || value === "-" || value === "--") return 0;
  let factor = 1;
  if (/(mil|k)$/.test(value)) {
    factor = 1000;
    value = value.replace(/(mil|k)$/, "");
  } else if (/(mi|m)$/.test(value)) {
    factor = 1_000_000;
    value = value.replace(/(mi|m)$/, "");
  }
  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  if (lastComma > lastDot) {
    // vírgula decimal (padrão brasileiro) ou milhar com vírgula sem decimais
    const decimals = value.length - lastComma - 1;
    value = decimals === 3 && lastDot === -1 && factor === 1 ? value.replace(/,/g, "") : value.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > lastComma) {
    const decimals = value.length - lastDot - 1;
    value = decimals === 3 && lastComma === -1 && factor === 1 ? value.replace(/\./g, "") : value.replace(/,/g, "");
  }
  const number = Number(value) * factor;
  return Number.isFinite(number) && number >= 0 ? number : NaN;
}

export function parseVideoId(raw: string) {
  const value = raw.trim();
  const fromUrl = value.match(/\/video\/(\d{8,25})/);
  if (fromUrl) return fromUrl[1];
  return /^\d{8,25}$/.test(value) ? value : null;
}

export function parseDay(raw: string) {
  const value = raw.trim();
  let m = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  return null;
}

function iso(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function parseMetrics(text: string): ParsedMetrics {
  const table = parseCsv(text);
  const errors: string[] = [];
  if (table.length < 2) return { rows: [], columns: {}, skipped: 0, errors: ["A planilha está vazia."] };
  // Alguns relatórios trazem linhas de título antes do cabeçalho.
  const headerIndex = table.findIndex((row) => row.some((cell) => aliases.videoId.includes(normalizeHeader(cell))));
  if (headerIndex === -1) {
    return { rows: [], columns: {}, skipped: 0, errors: ["Não encontrei a coluna do vídeo (ID ou link do vídeo)."] };
  }
  const header = table[headerIndex].map(normalizeHeader);
  const index: Partial<Record<keyof MetricRow, number>> = {};
  const columns: ParsedMetrics["columns"] = {};
  const used = new Set<number>();
  for (const key of Object.keys(aliases) as (keyof MetricRow)[]) {
    for (const alias of aliases[key]) {
      const i = header.findIndex((name, position) => !used.has(position) && name === alias);
      // Prefixo só para nomes compostos: "video" não pode capturar "video views".
      const j =
        i === -1 && alias.includes(" ")
          ? header.findIndex((name, position) => !used.has(position) && name.startsWith(alias + " "))
          : i;
      if (j !== -1) {
        index[key] = j;
        columns[key] = table[headerIndex][j].trim();
        used.add(j);
        break;
      }
    }
  }
  if (index.views === undefined && index.orders === undefined) {
    errors.push("Não encontrei colunas de visualizações nem de pedidos.");
  }
  const rows: MetricRow[] = [];
  let skipped = 0;
  for (const cells of table.slice(headerIndex + 1)) {
    const videoId = parseVideoId(cells[index.videoId!] ?? "");
    if (!videoId) {
      skipped++;
      continue;
    }
    const number = (key: keyof MetricRow) => (index[key] === undefined ? 0 : parseNumber(cells[index[key]!] ?? ""));
    const row: MetricRow = {
      videoId,
      day: index.day === undefined ? null : parseDay(cells[index.day] ?? ""),
      views: Math.round(number("views")),
      likes: Math.round(number("likes")),
      comments: Math.round(number("comments")),
      shares: Math.round(number("shares")),
      product_clicks: Math.round(number("product_clicks")),
      orders: Math.round(number("orders")),
      gmv_brl: Math.round(number("gmv_brl") * 100) / 100,
    };
    if (Object.values(row).some((value) => typeof value === "number" && Number.isNaN(value)) || (index.day !== undefined && !row.day)) {
      skipped++;
      continue;
    }
    rows.push(row);
  }
  return { rows, columns, skipped, errors };
}
