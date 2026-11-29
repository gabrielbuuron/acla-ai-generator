import { Workspace } from "./workspace";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return <Workspace section="dashboard" params={await searchParams} />;
}
