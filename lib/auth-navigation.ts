const sections = new Set([
  "/produtos",
  "/campanhas",
  "/criativos",
  "/videos",
  "/calendario",
  "/notificacoes",
]);

export const authDestinationCookie = "acla_auth_destination";

export function authDestination(value: unknown) {
  return typeof value === "string" && sections.has(value) ? value : "/";
}

export function loginHref(destination: unknown, name?: "erro" | "sucesso", value?: string) {
  const query = new URLSearchParams();
  const next = authDestination(destination);
  if (next !== "/") query.set("voltar", next);
  if (name && value) query.set(name, value);
  return query.size ? "/entrar?" + query.toString() : "/entrar";
}
