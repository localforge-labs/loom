import { createClient } from "@neon/neon-js";
import { api, ConnectedCrewBotServer, CrewBotServerInfo } from "./api";
import { dataApiUrl } from "./auth";

const registry = createClient({
  dataApi: {
    url: dataApiUrl,
    getToken: async () => {
      try {
        return (await api.dataApiToken()).token;
      } catch {
        return null;
      }
    },
  },
});

export async function registerHeadlessServer(info: CrewBotServerInfo): Promise<void> {
  if (!info.headless || !info.public_url || !info.account_id) return;
  const result = await registry.from("crewbot_servers").upsert(
    {
      instance_id: info.instance_id,
      name: info.name,
      public_url: info.public_url,
      app_version: info.app_version,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: "account_id,instance_id" },
  );
  if (result.error) throw new Error(result.error.message);
}

export async function listConnectedServers(): Promise<ConnectedCrewBotServer[]> {
  const result = await registry
    .from("crewbot_servers")
    .select("instance_id,name,public_url,app_version,last_seen_at")
    .order("name", { ascending: true });
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as ConnectedCrewBotServer[];
}
