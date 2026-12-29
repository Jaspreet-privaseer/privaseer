import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleFeedbackList } from "./handler.ts";

Deno.serve((req: Request) =>
  handleFeedbackList(req, {
    readKey: Deno.env.get("FEEDBACK_READ_KEY"),
    db: createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),
  })
);
