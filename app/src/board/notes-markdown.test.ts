import assert from "node:assert/strict";
import test from "node:test";
import { EditorSelection, EditorState, type StateCommand } from "@codemirror/state";
import {
  activeFormats, insertCodeBlock, insertLink, insertTable, lineBreak, linkAt, markdown, nest, newline,
  setHeading, toggleInline, toggleList, toggleQuote, toggleTask, webLink,
} from "./notes-markdown.ts";

// `|` is the caret. `<` and `>` in the marked pair «» bound a selection.
function start(marked: string) {
  const from = marked.search(/[|«]/), selected = marked.includes("«");
  const doc = marked.replace(selected ? /[«»]/g : /\|/, "");
  const to = selected ? marked.indexOf("»") - 1 : from;
  const br = lineBreak(doc);
  const convert = (at: number) => at - (br === "\r\n" ? doc.slice(0, at).split("\r\n").length - 1 : 0);
  return EditorState.create({
    doc, selection: EditorSelection.range(convert(from), convert(to)),
    extensions: [markdown, EditorState.lineSeparator.of(br)],
  });
}
function run(marked: string, command: StateCommand) {
  let state = start(marked);
  const handled = command({ state, dispatch: tr => { state = tr.state; } });
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return {
    handled, source: state.sliceDoc(), state,
    marked: from === to ? text.slice(0, from) + "|" + text.slice(from) : `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`,
  };
}

test("untouched source is exact for every line ending, trailing space and unfamiliar construct", () => {
  for (const source of [
    "Title\r\n=====\r\n\r\n* one\r\n* two  \r\n", "a\nb\r\nc\rd\n\n", "\n\n# x #\n\t- tab\n", "no newline at end  ",
    "<details>\n<b>raw</b>\n</details>\n\n[^1]: note\n~~~js\n```\n~~~\n", "é 🧪 \u00a0 \u200b\n",
  ]) {
    const state = EditorState.create({ doc: source, extensions: [markdown, EditorState.lineSeparator.of(lineBreak(source))] });
    assert.equal(state.sliceDoc(), source);
    const edited = state.update({ changes: { from: state.doc.length, insert: "!" } }).state;
    assert.equal(edited.sliceDoc(), source + "!");
  }
});

test("a CRLF file gains CRLF lines and no other changes", () => {
  assert.equal(run("* a\r\n* b|\r\n* c\r\n", newline).source, "* a\r\n* b\r\n* \r\n* c\r\n");
  assert.equal(run("a\r\n\r\n|\r\n\r\nb", insertTable).source, "a\r\n\r\n| Column | Notes |\r\n| --- | --- |\r\n|  |  |\r\n\r\nb");
});

test("inline formats wrap words, selections and lines, then come off cleanly", () => {
  assert.equal(run("keep th|is word", toggleInline("Bold")).marked, "keep **th|is** word");
  assert.equal(run("keep| word", toggleInline("Bold")).marked, "keep**|** word");
  assert.equal(run("keep **|** word", toggleInline("Bold")).marked, "keep | word");
  assert.equal(run("keep **this|** word", toggleInline("Bold")).marked, "keep **this**| word");
  assert.equal(run("keep **th|is** word", toggleInline("Bold")).marked, "keep th|is word");
  assert.equal(run("a «b c» d", toggleInline("Italic")).marked, "a *«b c»* d");
  assert.equal(run("a *«b c»* d", toggleInline("Italic")).marked, "a «b c» d");
  assert.equal(run("say |", toggleInline("Code")).marked, "say `|`");
  assert.equal(run("«- one\n- two »", toggleInline("Strikethrough")).source, "- ~~one~~\n- ~~two~~ ");
});

test("links wrap text, accept a selected URL and expose only safe targets", () => {
  assert.equal(run("see «the RFC» now", insertLink).marked, "see [the RFC](«https://») now");
  assert.equal(run("«https://example.org/a»", insertLink).marked, "[|](https://example.org/a)");
  assert.equal(linkAt(start("a [gu|ide](https://example.org/x \"T\")"), 5), "https://example.org/x");
  assert.equal(linkAt(start("go to www.exam|ple.org now"), 12), "https://www.example.org");
  assert.equal(linkAt(start("a [gu|ide][G g]\n\n[g  G]: https://example.org/ref"), 5), "https://example.org/ref");
  assert.equal(linkAt(start("a [gu|ide][missing]"), 5), undefined);
  assert.equal(webLink("https://example.org/a?b#c"), "https://example.org/a?b#c");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "https://me:pw@example.org", "//example.org",
    "./sibling.md", "https:\\\\example.org", "java\nscript:x", "https://exa\u202emple.org"]) assert.equal(webLink(bad), undefined, bad);
});

test("Enter continues lists, tasks and quotes, renumbers and exits an empty item", () => {
  assert.equal(run("- a|", newline).marked, "- a\n- |");
  assert.equal(run("  - [x] a|", newline).marked, "  - [x] a\n  - [ ] |");
  assert.equal(run("1. a|\n2. b\n3. c\n7. z", newline).marked, "1. a\n2. |\n3. b\n4. c\n7. z");
  assert.equal(run("1. a|\n1. b", newline).marked, "1. a\n1. |\n1. b");
  assert.equal(run("- a\n- |", newline).marked, "- a\n|");
  assert.equal(run("> a|", newline).marked, "> a\n> |");
  assert.equal(run("> |", newline).marked, "|");
  assert.equal(run("```\n- a|\n```", newline).marked, "```\n- a\n|\n```");
  assert.equal(run("|- a", newline).marked, "\n|- a");
});

test("block formats toggle whole lines, nest lists and leave code alone", () => {
  assert.equal(run("Go|al", setHeading(2)).marked, "## Go|al");
  assert.equal(run("## Go|al", setHeading(2)).marked, "Go|al");
  assert.equal(run("### Goal|", setHeading(0)).source, "Goal");
  assert.equal(run("«a\n\nb»", toggleList("Numbers")).source, "1. a\n\n2. b");
  assert.equal(run("- [ ] a|", toggleList("Bullets")).marked, "- a|");
  assert.equal(run("- a|", toggleList("Bullets")).marked, "a|");
  assert.equal(run("«a\nb»", toggleQuote).source, "> a\n> b");
  assert.equal(run("«> a\n> b»", toggleQuote).source, "a\nb");
  assert.equal(run("1. a\n2. b|\n   more", nest(false)).source, "1. a\n   2. b\n      more");
  assert.equal(run("- a\n  - b|\n    - c", nest(true)).source, "- a\n- b\n  - c");
  assert.equal(run("plain|", nest(false)).handled, false);
  assert.equal(run("```\n- a|\n```", nest(false)).handled, false);
  assert.equal(run("- [ ] ship|", toggleTask).marked, "- [x] ship|");
  assert.equal(run("- [X] ship|", toggleTask).source, "- [ ] ship");
  assert.equal(run("text\n«a ``` b»\nend", insertCodeBlock).source, "text\n\n````\na ``` b\n````\n\nend");
  assert.equal(run("text|", insertTable).marked, "text\n\n| «Column» | Notes |\n| --- | --- |\n|  |  |");
});

test("toolbar state follows the caret", () => {
  assert.deepEqual([...activeFormats(start("- **a *b|* c**"))].sort(), ["Bold", "Bullets", "Italic"]);
  assert.deepEqual([...activeFormats(start("> - [ ] a|"))].sort(), ["Quote", "Tasks"]);
  assert.deepEqual([...activeFormats(start("```\n- a|\n```"))], ["Code block"]);
});
