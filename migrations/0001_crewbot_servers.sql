CREATE TABLE public.crewbot_servers (
  account_id uuid NOT NULL DEFAULT (auth.user_id())::uuid,
  instance_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  public_url text NOT NULL CHECK (public_url ~ '^https?://'),
  app_version text NOT NULL CHECK (char_length(app_version) <= 40),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, instance_id)
);

ALTER TABLE public.crewbot_servers ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crewbot_servers TO authenticated;

CREATE POLICY crewbot_servers_owner_access
  ON public.crewbot_servers
  FOR ALL
  TO authenticated
  USING (account_id = (auth.user_id())::uuid)
  WITH CHECK (account_id = (auth.user_id())::uuid);
