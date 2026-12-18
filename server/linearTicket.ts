import type { PullRequest } from "./types.ts";

const LINEAR_API_URL = "https://api.linear.app/graphql";
const LINEAR_TIMEOUT_MS = 10_000;

const TICKET_QUERY = `
query($id: String!) {
  issue(id: $id) {
    identifier title description
    comments(first: 50) { nodes { body user { name } } }
  }
}`;

type LinearComment = { body: string; user: { name: string } | null };

export type LinearIssue = { identifier: string; title: string; description: string | null; comments: { nodes: LinearComment[] } };

type LinearResponse = { data?: { issue: LinearIssue | null } | null; errors?: { message: string }[] };

// - Check the PR title before Linear links.
export function ticketIdOf(pr: Pick<PullRequest, "title" | "body">): string | undefined {
  const inTitle = pr.title.match(/\b[A-Z]{2,10}-\d+\b/)?.[0];
  return inTitle ?? pr.body.match(/linear\.app\/[^/\s]+\/issue\/([A-Z]+-\d+)/i)?.[1].toUpperCase();
}

function describeComment(comment: LinearComment): string {
  return `[${comment.user?.name ?? "someone"}]: ${comment.body}`;
}

/** The ticket as plain text: title, description, then comments. */
export function describeTicket(issue: LinearIssue): string {
  const comments = issue.comments.nodes.map(describeComment);
  const commentSection = comments.length > 0 ? [`Comments:\n${comments.join("\n\n")}`] : [];
  return [`${issue.identifier}: ${issue.title}`, issue.description ?? "", ...commentSection].filter(Boolean).join("\n\n");
}

async function fetchIssue(ticketId: string, apiKey: string): Promise<LinearIssue | null> {
  const response = await fetch(LINEAR_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey },
    body: JSON.stringify({ query: TICKET_QUERY, variables: { id: ticketId } }),
    signal: AbortSignal.timeout(LINEAR_TIMEOUT_MS),
  });
  const payload = (await response.json()) as LinearResponse;
  if (payload.errors?.length) throw new Error(payload.errors[0].message);
  return payload.data?.issue ?? null;
}

/** The PR's Linear ticket; empty without a key, a ticket id or an answer. */
export async function readTicket(pr: PullRequest): Promise<string> {
  const apiKey = process.env.LINEAR_API_KEY;
  const ticketId = ticketIdOf(pr);
  if (!apiKey || !ticketId) return "";
  try {
    const issue = await fetchIssue(ticketId, apiKey);
    return issue ? describeTicket(issue) : "";
  } catch (error) {
    console.warn(`Could not read ${ticketId} from Linear:`, error);
    return "";
  }
}
