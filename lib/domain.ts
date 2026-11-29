export const timeZone = "America/Sao_Paulo";
export const dayFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone,
  dateStyle: "short",
});
export const dateTimeFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone,
  dateStyle: "short",
  timeStyle: "short",
});

export const campaignStatuses = {
  draft: "Rascunho",
  active: "Ativa",
  paused: "Pausada",
  archived: "Arquivada",
};
export const jobStatuses: Record<string, string> = {
  queued: "Na fila",
  processing: "Processando",
  completed: "Concluído",
  failed: "Falhou",
};

export function safeHttpUrl(input: string) {
  try {
    const url = new URL(input);
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function parseSchedule(local: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const date = new Date(local + ":00-03:00");
  if (!Number.isFinite(date.valueOf())) return null;
  const roundTrip = new Date(date.valueOf() - 3 * 3600000)
    .toISOString()
    .slice(0, 16);
  return roundTrip === local ? date : null;
}

export function monthBounds(input?: string, now = new Date()) {
  const month =
    input && /^[2-9]\d{3}-(0[1-9]|1[0-2])$/.test(input) && input < "9999-12"
      ? input
      : dayFormat.format(now).slice(0, 7);
  const [year, index] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, index - 1, 1));
  const days = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const adjacent = (offset: number) =>
    new Date(Date.UTC(year, index - 1 + offset, 1)).toISOString().slice(0, 7);
  return {
    month,
    start,
    days,
    previous: adjacent(-1),
    next: adjacent(1),
    offset: (start.getUTCDay() + 6) % 7,
  };
}
