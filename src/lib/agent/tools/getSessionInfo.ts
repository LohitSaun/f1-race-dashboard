import { z } from "zod";
import { openf1Agent } from "@/lib/openf1/client";
import { defineTool, sessionKeyField } from "./types";

export const getSessionInfo = defineTool({
  name: "getSessionInfo",
  description:
    "Get basic facts about a session: Grand Prix name, session type (Race, Qualifying...), " +
    "circuit, country, and start/end time. Use this first to confirm which event you are looking at.",
  inputSchema: z.object({ sessionKey: sessionKeyField }),
  async execute({ sessionKey }) {
    const [session] = await openf1Agent.getSessions({ session_key: sessionKey });
    if (!session) throw new Error(`No session found with session_key ${sessionKey}`);

    // The session row has the circuit but not the Grand Prix name — that lives on the meeting.
    const [meeting] = await openf1Agent.getMeetings({ meeting_key: session.meeting_key });

    return {
      sessionKey,
      grandPrix: meeting?.meeting_name ?? null,
      sessionName: session.session_name,
      sessionType: session.session_type,
      circuit: session.circuit_short_name,
      country: session.country_name,
      location: session.location,
      year: session.year,
      startUtc: session.date_start,
      endUtc: session.date_end,
    };
  },
});
