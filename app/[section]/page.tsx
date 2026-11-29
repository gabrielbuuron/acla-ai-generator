import { notFound } from "next/navigation";
import { Workspace, sections, type Section } from "../workspace";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [{ section }, query] = await Promise.all([params, searchParams]);
  if (!Object.hasOwn(sections, section)) notFound();
  return <Workspace section={section as Section} params={query} />;
}
