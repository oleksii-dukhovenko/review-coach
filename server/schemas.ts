import { z } from "zod";

const side = z.enum(["RIGHT", "LEFT"]).describe("RIGHT = new file line numbers, LEFT = deleted lines in the old file");

const proof = z.object({ file: z.string(), line: z.number().int(), side }).describe("The line you read that shows the claim");

const glossaryEntry = z.object({ term: z.string(), meaning: z.string().describe("Max 12 words. Plain words.") });

const flowStep = z.object({
  actor: z.string().describe("Who does this step: a part of the system, max 3 words, e.g. 'Bridge handler'. Reuse the exact same name for every step that part does. Max 5 different actors."),
  label: z.string().describe("Max 5 plain words on what happens, e.g. 'Settings page draws checkbox'. No file, function or folder names."),
  layer: z.enum(["screen", "logic", "api", "data", "device", "external", "test"]).describe("screen = UI; logic = app code; api = HTTP/GraphQL boundary; data = database or storage; device = hardware or local service; external = third party"),
  file: z.string(),
  line: z.number().int(),
  explanation: z.string().describe("Max 15 plain words: what happens here and why, readable without the code"),
  sends: z.string().describe("What this step hands to the next step, max 5 plain words, e.g. 'the order number'. No code names. Empty if it hands nothing on, and for the last step."),
  sendsExplained: z.string().describe(
    "For someone brand new to this codebase and this PR: what the thing in sends is, in everyday words, and where it comes from "
    + "(who or what makes it, and from what). One or two short sentences, max 35 words. "
    + "Everyday words: no terms like stdout, payload, boolean or null. "
    + "If a code name must appear, say what it means right next to it. Empty when sends is empty.",
  ),
  inPlainWords: z.string().describe(
    "This step as one sentence of a story told to someone who has never seen the code, max 30 words. "
    + "Carry on from the step before ('Next', 'That', 'Then'). Say what is happening in the real world and why. "
    + "The first time a part of the system appears, say what it is in a few words, "
    + "e.g. 'the hardware service (the program on the terminal that talks to its card reader and printer)'. "
    + "No function, file, variable or env var names.",
  ),
});

const openingAction = z.string().describe(
  "Start with one complete sentence about a person, their action and goal. Use a concrete example, max 25 words. "
  + "For background work, name the real trigger. No code names. Carry the same example through the flow.",
);

const moreStory = z.object({
  moment: openingAction,
  flow: z.array(flowStep).describe("This story's run in order, entry point first, 3-6 steps. Same rules as flow."),
});

const hardIdea = z.object({
  conceptKey: z.string().describe("kebab-case id, e.g. go-defer, dart-import-prefix"),
  title: z.string().describe("Plain name, max 6 words"),
  oneLiner: z.string().describe("The whole idea in one plain sentence, max 20 words, no jargon"),
  analogy: z.string().describe("One everyday image, one sentence, max 15 words"),
  jsExample: z.string().describe("A JS/Node one-liner that does the same thing, or empty"),
  term: z.string().describe("The technical name, e.g. 'import prefix'"),
  file: z.string().describe("Where it shows up in this PR"),
  line: z.number().int(),
});

const noteTitle = z.string().describe(
  "A plain sentence with a subject and a verb that names the real thing in this code, max 10 words. "
  + "Good: 'onKey returns false so the key still reaches the widget'. Bad: 'Wrap, then always forward', 'false means not handled'.",
);

const noteOneLiner = z.string().describe(
  "What this code does and why, max 25 words, readable without seeing the code. Name the actual function or variable. "
  + "No unexplained shorthand ('marking', 'the slot', 'the old one'): say which thing. Shown first; the explanation is behind a click.",
);

const teachingNote = z.object({
  line: z.number().int().describe("The line that shows the idea, e.g. the `return false`, not the start of its function"),
  endLine: z.number().int().describe("Last line the note is about. Same as line unless the idea truly spans lines; max 5 lines."),
  side,
  kind: z.enum(["syntax", "pattern", "design"]),
  conceptKey: z.string().describe("kebab-case id, e.g. go-defer, sql-transaction"),
  title: noteTitle,
  oneLiner: noteOneLiner,
  explanation: z.string().describe("Assume I know nothing. Max 4 short lines or bullets. Name the technical term at the end."),
  jsExample: z.string().describe("JS/Node equivalent, or empty if none"),
});

const questionText = z.string().describe(
  "Max 55 words, for a reader who has never seen this PR, this feature, or this codebase. Explain first, then ask. "
  + "First one plain sentence on what this code does. Then one on why it matters here. "
  + "Then one thing to check that the reader can answer from the code shown, e.g. 'Check: what happens when the list is empty?'. "
  + "Never ask 'Did you notice': the reader has not noticed anything yet. "
  + "Explain every code name in a few words the first time, e.g. '`findRow` (a test helper that finds one table row)'. "
  + "Never assume the reader read the PR description. Never states the answer.",
);

const questionBecause = z.string().describe(
  "The answer in max 2 short sentences, plain words: what goes wrong and for whom, consequence first. Explain any code name you use.",
);

const questionExample = z.string().describe(
  "A concrete example in max 3 lines: what someone does, and what happens. A short code snippet only if words cannot show it.",
);

const coachingQuestion = z.object({
  id: z.string().describe("Unique within this walkthrough, e.g. q1"),
  line: z.number().int(),
  endLine: z.number().int().describe("Last line the question is about. Same as line for one line."),
  side,
  question: questionText,
  because: questionBecause,
  example: questionExample,
  severity: z.enum(["problem", "worth-knowing"]),
  source: z.enum(["logic", "style-guide", "readability"]),
  suggestedComment: z.string().describe("GitHub review comment text if I confirm it. Bullets, plain words, no em dashes."),
  proof,
});

const tourStop = z.object({
  file: z.string(),
  whyItMatters: z.string().describe("One plain sentence, max 20 words: this file's role in the change"),
  notes: z.array(teachingNote),
  questions: z.array(coachingQuestion),
});

// Plain words for the story a newcomer reads first.
//   - Example jargon, from a real start-here card: "health check blips", "not in recovery", "NETIP".
const PLAIN_WORDS = "Everyday words only: no jargon, setting or field names, flags, or database terms. "
  + "Say what a technical term means instead of using it. "
  + "A tool's name (e.g. HAProxy) may appear with a few words saying what it does. "
  + "No file, function or folder names.";

const startHere = z.object({
  problem: z.string().describe(`What goes wrong or is missing without this PR, and who feels it. One sentence, max 25 words. ${PLAIN_WORDS}`),
  fix: z.string().describe(`What this PR changes to solve it. One sentence, max 25 words. ${PLAIN_WORDS}`),
  howYouNotice: z.string().describe(`What a person would see or measure differently after it lands. One sentence, max 25 words. Say 'Nothing visible' and what stays the same if so. ${PLAIN_WORDS}`),
});

const story = z.object({
  moment: openingAction,
  startHere: startHere.describe("The first thing the reader sees, before any code. Assume they know nothing about this repo."),
  tldr: z.string().describe(`The whole PR in one plain sentence, max 20 words. ${PLAIN_WORDS}`),
  before: z.string().describe(`What a person saw or what happened before this PR. Max 2 short sentences. ${PLAIN_WORDS}`),
  after: z.string().describe(`What a person sees or what happens after this PR. Max 2 short sentences. ${PLAIN_WORDS}`),
  whatItDoes: z.string().describe(`What the PR is trying to do, 2-4 short sentences. ${PLAIN_WORDS}`),
  whyNeeded: z.string().describe(`The problem it solves and who feels it, max 2 sentences. ${PLAIN_WORDS}`),
  glossary: z.array(glossaryEntry).describe("Domain nouns used below, defined first. Max 8."),
});

export const plainWordsSchema = z.object({
  notes: z.array(z.object({ id: z.string().describe("The note id, exactly as given"), title: noteTitle, oneLiner: noteOneLiner })),
  questions: z.array(z.object({
    id: z.string().describe("The question id, exactly as given"), question: questionText, because: questionBecause, example: questionExample,
  })),
});

const shouldExist = z.object({
  verdict: z.enum(["yes", "probably", "unclear", "probably-not"]).describe("Your honest call on whether this change should exist at all"),
  answer: z.string().describe(`The answer in one plain sentence, max 25 words. ${PLAIN_WORDS}`),
  reasons: z.array(z.string()).describe(
    `2-4 short plain sentences, max 25 words each, covering what you checked: the real problem and who feels it, `
    + `what happens if it is never merged, and whether existing code or a simpler change already covers it. ${PLAIN_WORDS}`,
  ),
});

export const walkthroughSchema = z.object({
  story,
  shouldExist: shouldExist.describe("Should this PR exist at all, and why. Check the code before you answer; never assume."),
  hardIdeas: z.array(hardIdea).describe("The 1-4 ideas in this PR hardest for the reader to grasp, explained simply. Skip ones listed as already known."),
  flow: z.array(flowStep).describe("Call chain in run order, entry point first. 3-6 steps."),
  moreStories: z.array(moreStory).describe(
    "Only when the PR does more than one separate thing a person would notice: one short story per other thing, max 3. "
    + "flow tells the main one. Empty for most PRs.",
  ),
  tour: z.array(tourStop).describe("Non-skim files, in the order the code runs"),
});

export const walkthroughUpdateSchema = z.object({
  sinceLastTime: z.string().describe("What the new commits changed, in max 2 short plain sentences"),
  stops: z.array(tourStop).describe("Exactly one stop per file under 'Files to redo', in the order the code runs"),
  story: story.nullable().describe("A corrected story only if the old one is now wrong; otherwise null"),
  shouldExist: shouldExist.nullable().describe("A corrected answer only if the new commits change it; otherwise null"),
  flow: z.array(flowStep).describe(
    "The whole flow for the code as it is now, 3-6 steps. Copy old steps that still hold word for word. "
    + "Rewrite or add steps for what the new commits changed.",
  ),
  moreStories: z.array(moreStory).describe(
    "The other stories for the code as it is now, same rules as before. Copy old ones that still hold. Empty if the PR does one thing.",
  ),
  newHardIdeas: z.array(hardIdea).describe("Hard ideas the new code adds. Usually empty."),
});

export type Walkthrough = z.infer<typeof walkthroughSchema>;
export type WalkthroughUpdate = z.infer<typeof walkthroughUpdateSchema>;
export type TourStop = z.infer<typeof tourStop>;
export type HardIdea = z.infer<typeof hardIdea>;
export type MoreStory = z.infer<typeof moreStory>;
export type ShouldExist = z.infer<typeof shouldExist>;
export type StartHere = z.infer<typeof startHere>;
export type Proof = z.infer<typeof proof>;

const codePiece = z.object({
  file: z.string(),
  firstLine: z.number().int().describe("First line of the code this is about. Take the whole function or block, not one line of it."),
  lastLine: z.number().int(),
  side: side.describe("RIGHT for new-file line numbers; deleted lines between them come along. LEFT only when the code was purely deleted."),
});

const changeStep = z.object({
  sentence: z.string(),
  value: z.string().describe("Short example result at this point, or empty when there is no value."),
  lines: z.array(z.object({
    file: z.string(),
    side,
    line: z.number().int(),
    expression: z.string().describe("Exact unique substring on this line, or empty to light the whole line."),
  })),
});

const storyChange = z.object({
  title: z.string().describe(
    "What happens now, as one sentence with a subject and a verb, max 11 words. The subject is a person or a part of the app a person would recognize. "
    + "Good: 'The popup puts that sale first and selects it'. Bad: 'The controller puts it first', 'The dialog hands over an id'. Never say controller, dialog, widget, helper, handler, service, hook or id.",
  ),
  text: z.string().describe(
    "How it happens, max 45 words, 2-3 short sentences, in this order: what this code gets, what it does with it or stores, what it passes on and to whom. "
    + "Use the example from the moment ('table 12'). Say what it did before if that changed. Explain any code name you use.",
  ),
  steps: z.array(changeStep).describe("2-6 steps for logic worth following. Empty for simple changes."),
  pieces: z.array(codePiece).describe("The code that does it, 1-3 pieces, at most about 40 lines together. Only lines shown in the diff."),
});

const storyMoment = z.object({
  title: z.string().describe("Max 7 words: who does what, e.g. 'Server taps Transfer Sales', 'Manager saves the tip rule', 'Terminal boots up'."),
  who: z.string().describe("One or two words: the person's job (Server, Cashier, Manager, Cook, Support, Developer), or the thing that starts it when no person does (Terminal, Nightly job)."),
  action: z.string().describe(
    "The story's opening, one concrete sentence, max 25 words: where the person is, and what they press or do. Use a real-looking example. "
    + "e.g. 'A server has table 12's sale open on the register and taps Transfer Sales.' Only buttons and screens you saw in the code or the PR description.",
  ),
  before: z.string().describe("What this person saw at this moment before the PR, max 20 words. Empty if this moment is new."),
  now: z.string().describe("What this person sees at this moment now, max 20 words. 'Nothing visible' and what stays the same if so."),
  role: z.enum(["core", "follow-on", "supporting"]).describe("core = the heart of the change; follow-on = what it forces elsewhere; supporting = docs, types, config"),
  changes: z.array(storyChange).describe("What the app does in response, in the order it runs, 1-5 of them. Each one picks up what the one before handed on."),
});

export const guideSchema = z.object({
  headline: z.string().describe("Max 14 words: what a person can do now that they could not before, e.g. 'A server can hand off the sale they are in without hunting for it'."),
  moments: z.array(storyMoment).describe("The user's story in the order they would live it, 1-6 moments. What most people do most often comes first; supporting work comes last."),
});

export type Guide = z.infer<typeof guideSchema>;

const threadVerdict = z.object({
  threadId: z.string(),
  meaning: z.string().describe("What the reviewer is saying, one plain sentence, max 20 words"),
  verdict: z.enum(["valid", "noise", "unsure"]),
  why: z.string().describe("Why it is valid or noise, max 2 short sentences, consequence first"),
  example: z.string().describe("A concrete example of the problem, or of why it cannot happen, max 3 lines"),
  draftReply: z.string().describe("For noise or unsure: reply text in bullets, plain words, no em dashes. Empty for valid."),
  proposedFix: z.string().describe("For valid: a unified diff against the current files. Empty otherwise."),
  proof,
});

export const triageSchema = z.object({ threads: z.array(threadVerdict) });

export type Triage = z.infer<typeof triageSchema>;
export type ThreadVerdict = z.infer<typeof threadVerdict>;

const evidence = z.object({
  file: z.string().describe("Repo path of the code, or the exact name of one of the documents given"),
  line: z.number().int(),
  side,
  quote: z.string().describe("Copied character for character from one line of that file, long enough to be recognizable. Checked by a program."),
});

const claimVerdict = z.object({
  id: z.string().describe("The claim id, exactly as given"),
  verdict: z.enum(["confirmed", "corrected", "unproven"]),
  evidence: z.array(evidence).describe("One quote per step of the proof. Empty only for unproven."),
  corrections: z.array(z.object({ name: z.string().describe("The text's name, as given"), text: z.string().describe("The whole corrected text") }))
    .describe("Only for corrected: the texts that change. Empty otherwise."),
});

export const factCheckSchema = z.object({ claims: z.array(claimVerdict).describe("Exactly one per claim id") });

export type Evidence = z.infer<typeof evidence>;
export type ClaimVerdict = z.infer<typeof claimVerdict>;

/** Claude's schema check rejects the "$schema" key zod adds. */
function toClaudeJsonSchema(schema: z.ZodType): object {
  const { $schema: _unused, ...jsonSchema } = z.toJSONSchema(schema);
  return jsonSchema;
}

export const walkthroughJsonSchema = toClaudeJsonSchema(walkthroughSchema);
export const walkthroughUpdateJsonSchema = toClaudeJsonSchema(walkthroughUpdateSchema);
export const triageJsonSchema = toClaudeJsonSchema(triageSchema);
export const guideJsonSchema = toClaudeJsonSchema(guideSchema);
export const factCheckJsonSchema = toClaudeJsonSchema(factCheckSchema);
export const plainWordsJsonSchema = toClaudeJsonSchema(plainWordsSchema);
