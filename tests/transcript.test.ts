import { describe, it, expect } from "vitest";
import {
  readSubtitles,
  serializeSubtitles,
  parseTime,
  formatLength,
  formatTime,
  plainTextCues,
  activeCue,
  SubtitleLimitError,
} from "../src/lib/transcript";
/** Only the captions of a file. */
const parseSubtitles = (...file: Parameters<typeof readSubtitles>) =>
  readSubtitles(...file).cues;
const srt =
  "1\n00:00:01,250 --> 00:00:03,500\nHello world.\n\n2\n00:00:04,000 --> 00:00:07,000\nA second\nline.";
describe("subtitle imports", () => {
  it("parses SRT with milliseconds and multiline captions", () => {
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      start: 1.25,
      end: 3.5,
      text: "Hello world.",
    });
    expect(cues[1].text).toBe("A second line.");
  });
  it("accepts VTT header, cue identifiers, settings, BOM and CRLF", () => {
    const input =
      "\uFEFFWEBVTT\r\n\r\nintro\r\n00:01.000 --> 00:02.500 align:start\r\n<b>Hello</b> there";
    expect(parseSubtitles(input)[0]).toMatchObject({
      start: 1,
      end: 2.5,
      text: "Hello there",
    });
  });
  it("rejects backwards and invalid cues and clamps source duration", () => {
    expect(
      parseSubtitles("1\n00:03 --> 00:02\nBad\n\n2\ninvalid --> 00:04\nBad"),
    ).toEqual([]);
    expect(parseSubtitles(srt, 5)[1].end).toBe(5);
  });
  it("re-times partial captions to a selected clip", () => {
    const text = serializeSubtitles(parseSubtitles(srt), 2, 5);
    expect(text).toContain("00:00:00,000 --> 00:00:01,500");
    expect(text).toContain("00:00:02,000 --> 00:00:03,000");
  });
  it("round trips VTT and SRT timing", () => {
    for (const vtt of [true, false]) {
      const cues = parseSubtitles(srt);
      expect(
        parseSubtitles(serializeSubtitles(cues, 0, Infinity, vtt)),
      ).toEqual(cues);
    }
  });
  it.each(["\n", "\r\n", "\r"])(
    "keeps all words after blank and whitespace-only caption lines with %j line endings",
    (newline) => {
      const text = [
        "",
        "First paragraph",
        "",
        " \t ",
        "Second paragraph",
        "مرحبا 世界 🌍",
        "",
      ].join(newline);
      const cues = [
        { id: "paragraphs", start: 4, end: 7, text },
        { id: "next", start: 8, end: 10, text: "A separate caption" },
      ];
      for (const vtt of [false, true]) {
        const exported = serializeSubtitles(cues, 5, 9, vtt);
        expect(exported).toContain(
          "First paragraph\nSecond paragraph\nمرحبا 世界 🌍",
        );
        expect(parseSubtitles(exported)).toEqual([
          {
            id: "cue-0",
            start: 0,
            end: 2,
            text: "First paragraph Second paragraph مرحبا 世界 🌍",
          },
          { id: "cue-1", start: 3, end: 4, text: "A separate caption" },
        ]);
      }
      expect(cues[0].text).toBe(text);
    },
  );
  it("carries millisecond rounding into the next minute", () => {
    expect(
      serializeSubtitles([{ id: "a", start: 59.9999, end: 61, text: "Hi" }]),
    ).toContain("00:01:00,000");
  });
  it("handles boundaries and proportional pasted text", () => {
    expect(activeCue(parseSubtitles(srt), 3.5)).toBeUndefined();
    expect(plainTextCues("", 10)).toEqual([]);
    const cues = plainTextCues("First thought. Second thought.", 30);
    expect(cues[0].start).toBe(0);
    expect(cues.at(-1)?.end).toBe(30);
  });
  it("formats hours and parses fractional seconds", () => {
    expect(formatTime(3661)).toBe("1:01:01");
    expect(formatTime(61)).toBe("01:01");
    expect(formatTime(3661.5, true)).toBe("1:01:01.5");
    expect(formatTime(59.99, true)).toBe("00:59.9");
    // What computers make of 5, 2.3 and 0.6 after a little arithmetic.
    expect(formatTime(35.24 - 30.24)).toBe("00:05");
    expect(formatTime(2.3, true)).toBe("00:02.3");
    expect(formatTime(0.2 * 3, true)).toBe("00:00.6");
    // Videos end a millisecond before the next one begins.
    expect(formatTime(8.999, true)).toBe("00:09.0");
    expect(formatTime(8.999)).toBe("00:09");
    expect(formatTime(8.998, true)).toBe("00:08.9");
    expect(formatLength(8.44)).toBe("8.4 s");
    expect(formatLength(42.6, 0)).toBe("43 s");
    // Nothing is sixty seconds long.
    expect(formatLength(59.94)).toBe("59.9 s");
    expect(formatLength(59.98)).toBe("01:00");
    expect(formatLength(60)).toBe("01:00");
    expect(formatLength(89.7)).toBe("01:30");
    expect(formatLength(10_575.4)).toBe("2:56:15");
    expect(parseTime("01:02:03,250")).toBe(3723.25);
    expect(parseTime("-1")).toBeNaN();
  });
});

describe("subtitle plain text and markup", () => {
  const parsePayload = (payload: string, vtt = false) =>
    parseSubtitles(
      `${vtt ? "WEBVTT\n\n" : ""}1\n00:00:01.000 --> 00:00:03.500\n${payload}`,
    );

  it.each([
    "<Enter>",
    "Press <Enter> & continue",
    "1 < 2 > 0; x <= y & z >= w",
    "AT&T, fish & chips, bare < and >",
    "&lt;Enter&gt; &amp; &#38; &#x1F600;",
    "<b>literal user text</b>",
    '<script>alert("&lt;hello&gt;")</script>',
    "مرحبا بالعالم 世界 한글 🌍 e\u0301 \u200fRTL\u200e",
  ])("round trips literal caption text %j in both formats", (text) => {
    const cues = [{ id: "source", start: 1.25, end: 3.5, text }];
    for (const vtt of [false, true]) {
      const firstImport = parseSubtitles(
        serializeSubtitles(cues, 0, Infinity, vtt),
      );
      expect(firstImport).toEqual([
        { id: "cue-0", start: 1.25, end: 3.5, text },
      ]);
      expect(
        parseSubtitles(serializeSubtitles(firstImport, 0, Infinity, vtt)),
      ).toEqual(firstImport);
    }
    expect(cues[0].text).toBe(text);
  });

  it("escapes plain text payloads without changing timing syntax", () => {
    for (const vtt of [false, true]) {
      const exported = serializeSubtitles(
        [{ id: "source", start: 4, end: 7, text: "<Enter> & &lt;" }],
        5,
        6,
        vtt,
      );
      expect(exported).toContain("\n&lt;Enter&gt; &amp; &amp;lt;\n");
      expect(parseSubtitles(exported)).toEqual([
        { id: "cue-0", start: 0, end: 1, text: "<Enter> & &lt;" },
      ]);
    }
  });

  it.each([
    ["&am<b></b>p;", "&amp;"],
    ["&<i></i>amp;", "&amp;"],
    ["&#x<u></u>41;", "&#x41;"],
    ["<b>&lt;i&gt;literal&lt;/i&gt;</b>", "<i>literal</i>"],
    ["&lt;b&gt;&amp;lt;hi&amp;gt;&lt;/b&gt;", "<b>&lt;hi&gt;</b>"],
  ])("decodes each original text run once: %s", (payload, expected) => {
    for (const vtt of [false, true]) {
      expect(parsePayload(payload, vtt)[0].text).toBe(expected);
    }
  });

  it("strips balanced SRT formatting while retaining its text", () => {
    expect(
      parsePayload(
        '<b>Bold <i>and</i></b> <u>underlined</u> <font color="#ffffff">white</font>',
      )[0].text,
    ).toBe("Bold and underlined white");
  });

  it("accepts SRT font attributes and case-insensitive formatting names", () => {
    expect(
      parsePayload(
        '<B>Bold</B> <FONT COLOR=red FACE="Times New Roman" SIZE=4>Font</FONT>',
      )[0].text,
    ).toBe("Bold Font");
    expect(
      parsePayload('<font mystery="red">Unknown attribute</font>')[0].text,
    ).toBe('<font mystery="red">Unknown attribute</font>');
    expect(parsePayload("<B>Bold</B> <b>lowercase</b>", true)[0].text).toBe(
      "<B>Bold</B> lowercase",
    );
  });

  it("strips WebVTT formatting, classes, languages, ruby, and voice spans", () => {
    expect(
      parsePayload(
        "<b.emphasis>Bold</b> <c.yellow>Gold</c> <ruby>漢<rt>kan</rt></ruby> <lang ja>日本語</lang> <v Speaker>Voice</v>",
        true,
      )[0].text,
    ).toBe("Bold Gold 漢kan 日本語 Voice");
    expect(
      parsePayload("<v Speaker>Unclosed leading voice", true)[0].text,
    ).toBe("Unclosed leading voice");
    expect(parsePayload("<v O'Brien>Hello", true)[0].text).toBe("Hello");
  });

  it.each([
    "<Enter>",
    "1 < 2 > 0; x <= y & z >= w",
    "<b>unclosed",
    "orphan </b>",
    '<b attr="x">text</b>',
    "< b>spaced</ b>",
    "<b/>self closing",
    '<script>alert("hello")</script>',
    '<widget title="<b>">x</widget>',
  ])("preserves unknown or malformed source tags: %s", (payload) => {
    for (const vtt of [false, true]) {
      expect(parsePayload(payload, vtt)[0].text).toBe(payload);
    }
  });

  it("keeps format-specific and ambiguous voice markup as literal text", () => {
    expect(parsePayload("<c.yellow>Gold</c>")[0].text).toBe(
      "<c.yellow>Gold</c>",
    );
    expect(parsePayload("<v Speaker>Voice")[0].text).toBe("<v Speaker>Voice");
    expect(parsePayload("Text <v Speaker>Voice", true)[0].text).toBe(
      "Text <v Speaker>Voice",
    );
    expect(parsePayload('<font color="red">Text</font>', true)[0].text).toBe(
      '<font color="red">Text</font>',
    );
  });

  it("retains crossed formatting wrappers instead of treating them as nested", () => {
    const payload = "Before <b>bold <i>italic</b> rest</i> after";
    for (const vtt of [false, true]) {
      expect(parsePayload(payload, vtt)[0].text).toBe(payload);
    }
  });

  it("strips valid WebVTT cue timestamps but retains malformed timestamps", () => {
    expect(
      parsePayload("First <00:00:02.000>second <00:99.000> <123>", true)[0]
        .text,
    ).toBe("First second <00:99.000> <123>");
    expect(parsePayload("First <00:00:02.000>second")[0].text).toBe(
      "First <00:00:02.000>second",
    );
  });

  it("strips only increasing timestamps strictly inside the cue interval", () => {
    expect(
      parsePayload(
        "A<00:01.000>B<00:02.000>C<00:02.000>D<00:01.500>E<00:03.000>F<00:03.500>G",
        true,
      )[0].text,
    ).toBe("A<00:01.000>BC<00:02.000>D<00:01.500>EF<00:03.500>G");
  });

  it("validates cue timestamps against the original end before duration clamping", () => {
    expect(
      parseSubtitles(
        "WEBVTT\n\n00:00:01.000 --> 00:00:05.000\nBefore <00:03.000>after",
        2,
      ),
    ).toEqual([{ id: "cue-0", start: 1, end: 2, text: "Before after" }]);
  });

  it("preserves timestamp-like tags without the exact WebVTT clock syntax", () => {
    const payload = "<2.000> <00:02.00> <0:02.000> <00:00:02.0000> <00:60.000>";
    expect(parsePayload(payload, true)[0].text).toBe(payload);
    expect(
      parseSubtitles(
        "WEBVTT\n\n00:00:00.000 --> 02:00:00.000\nBefore <99:00.000>after",
      )[0].text,
    ).toBe("Before <99:00.000>after");
  });

  it.each([
    [
      "&#60;Enter&#62; &#38; &#128512; &#x1F600; &#X1f600;",
      "<Enter> & 😀 😀 😀",
    ],
    ["&#0; &#55296; &#xDFFF; &#1114112; &#x110000;", "� � � � �"],
    ["&#128; &#x80;", "€ €"],
    ["&CounterClockwiseContourIntegral; &NotEqualTilde;", "∳ \u2242\u0338"],
    [
      "&lrm;مرحبا&rlm; 世界 한글 &#x1F30D; e&#769; [&nbsp;]",
      "\u200eمرحبا\u200f 世界 한글 🌍 e\u0301 [\u00a0]",
    ],
    ["&#-1; &#x; &#; &unknown;", "&#-1; &#x; &#; &unknown;"],
  ])("applies HTML character reference rules: %s", (payload, expected) => {
    for (const vtt of [false, true]) {
      expect(parsePayload(payload, vtt)[0].text).toBe(expected);
    }
  });

  it("requires semicolons in SRT and accepts legacy HTML references in WebVTT", () => {
    const payload = "A &amp B &copy C &#65 D &#x41 E &lt F &notit;";
    expect(parsePayload(payload)[0].text).toBe(payload);
    expect(parsePayload(payload, true)[0].text).toBe(
      "A & B © C A D A E < F ¬it;",
    );
  });

  it("selects WebVTT decoding only for an actual WebVTT header", () => {
    expect(
      parseSubtitles("WEBVTTish\n00:00:01.000 --> 00:00:02.000\n&copy text")[0]
        .text,
    ).toBe("&copy text");
    expect(
      parseSubtitles(
        "\uFEFFWEBVTT - exported captions\n\n00:00:01.000 --> 00:00:02.000\n&copy text",
      )[0].text,
    ).toBe("© text");
  });

  it("decodes entity newlines after identifying adjacent cues and their times", () => {
    for (const vtt of [false, true]) {
      const input = `${vtt ? "WEBVTT\n\n" : ""}1\n00:00:01.000 --> 00:00:02.000\nA&#10;&#10;2&#10;00:00:03,000 --&gt; 00:00:04,000&#10;B\n\n2\n00:00:04.000 --> 00:00:05.000\nActual next &amp; final`;
      expect(parseSubtitles(input)).toEqual([
        {
          id: "cue-0",
          start: 1,
          end: 2,
          text: "A\n\n2\n00:00:03,000 --> 00:00:04,000\nB",
        },
        {
          id: "cue-1",
          start: 4,
          end: 5,
          text: "Actual next & final",
        },
      ]);
    }
  });

  it.each(["\n", "\r\n", "\r"])(
    "imports adjacent cues with %j line endings",
    (newline) => {
      for (const vtt of [false, true]) {
        const input =
          `${vtt ? "WEBVTT\n\n" : ""}1\n00:00:01.000 --> 00:00:02.000\nFirst &amp; cue\n\n2\n00:00:03.000 --> 00:00:04.000\nSecond cue`.replaceAll(
            "\n",
            newline,
          );
        expect(parseSubtitles(input)).toEqual([
          { id: "cue-0", start: 1, end: 2, text: "First & cue" },
          { id: "cue-1", start: 3, end: 4, text: "Second cue" },
        ]);
      }
    },
  );

  it.each(["NOTE", "NOTE comment", "NOTE\tcomment"])(
    "ignores a WebVTT %j block even when it contains cue syntax",
    (note) => {
      const input = `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nBefore\n\n${note}\n00:00:02.000 --> 00:00:03.000\nComment only\n\n00:00:03.000 --> 00:00:04.000\nAfter`;
      expect(parseSubtitles(input)).toEqual([
        { id: "cue-0", start: 1, end: 2, text: "Before" },
        { id: "cue-1", start: 3, end: 4, text: "After" },
      ]);
    },
  );

  it.each([
    { vtt: true, identifier: "NOTEfoo" },
    { vtt: false, identifier: "NOTE" },
    { vtt: false, identifier: "NOTE comment" },
  ])(
    "retains the valid cue identifier $identifier with vtt=$vtt",
    ({ vtt, identifier }) => {
      const input = `${vtt ? "WEBVTT\n\n" : ""}${identifier}\n00:00:01.000 --> 00:00:02.000\nReal cue`;
      expect(parseSubtitles(input)).toEqual([
        { id: "cue-0", start: 1, end: 2, text: "Real cue" },
      ]);
    },
  );
});

describe("subtitle parsing limits", () => {
  const cue = (text: string, start = 0, end = 1) =>
    `${start} --> ${end}\n${text}`;

  it("counts accepted cues only and rejects the first cue beyond 20,000", () => {
    const accepted = Array.from({ length: 20_000 }, (_, i) =>
      cue("x", i, i + 1),
    ).join("\n\n");
    const ignored = [
      cue("Backwards", 2, 1),
      "invalid --> 1\nInvalid timestamp",
      cue("Outside duration", 30_000, 30_001),
      cue("<b></b>"),
    ].join("\n\n");
    const source = `${ignored}\n\n${accepted}\n\n${ignored}`;
    const cues = parseSubtitles(source, 25_000);
    expect(cues).toHaveLength(20_000);
    expect(cues[0]).toEqual({ id: "cue-0", start: 0, end: 1, text: "x" });
    expect(cues.at(-1)).toEqual({
      id: "cue-19999",
      start: 19_999,
      end: 20_000,
      text: "x",
    });
    expect(() =>
      parseSubtitles(`${source}\n\n${cue("Extra", 20_000, 20_001)}`, 25_000),
    ).toThrow(SubtitleLimitError);
  });

  it("allows 20,000 decoded characters per caption and rejects rather than truncating", () => {
    const text = "x".repeat(20_000);
    expect(parseSubtitles(`${cue(text)}\n\n${cue(text, 1, 2)}`)).toEqual([
      { id: "cue-0", start: 0, end: 1, text },
      { id: "cue-1", start: 1, end: 2, text },
    ]);
    expect(() =>
      parseSubtitles(`${cue("Valid first")}\n\n${cue(`${text}x`, 1, 2)}`),
    ).toThrow(/Caption 2 exceeds 20,000 characters/);
  });

  it("measures decoded UTF-16 characters rather than raw entity source length", () => {
    const encoded = "&#x1F600;".repeat(10_000);
    const decoded = "😀".repeat(10_000);
    expect(decoded).toHaveLength(20_000);
    expect(encoded.length).toBeGreaterThan(20_000);
    for (const header of ["", "WEBVTT\n\n"]) {
      expect(parseSubtitles(`${header}${cue(encoded)}`)).toEqual([
        { id: "cue-0", start: 0, end: 1, text: decoded },
      ]);
      expect(() => parseSubtitles(`${header}${cue(`${encoded}x`)}`)).toThrow(
        SubtitleLimitError,
      );
    }
  });

  it("trims outer whitespace across tags but counts whitespace before later text", () => {
    const text = "x".repeat(20_000);
    const payload = ` \t${text} <b></b> \t`;
    expect(parseSubtitles(cue(payload))).toEqual([
      { id: "cue-0", start: 0, end: 1, text },
    ]);
    expect(() => parseSubtitles(cue(`${payload}y`))).toThrow(
      /Caption 1 exceeds 20,000 characters/,
    );
  });

  it("bounds raw formatting tokens per cue even when they decode to one character", () => {
    const nested = `${"<b>".repeat(10_000)}x${"</b>".repeat(10_000)}`;
    expect(parseSubtitles(`${cue(nested)}\n\n${cue(nested, 1, 2)}`)).toEqual([
      { id: "cue-0", start: 0, end: 1, text: "x" },
      { id: "cue-1", start: 1, end: 2, text: "x" },
    ]);
    expect(() => parseSubtitles(cue(`${nested}<unknown>`))).toThrow(
      SubtitleLimitError,
    );
  });

  it("rejects excessive unknown angle-tag tokens too", () => {
    expect(() => parseSubtitles(cue("<unknown>".repeat(20_001)))).toThrow(
      "A caption contains too much subtitle markup. Simplify its formatting and import it again.",
    );
  });
});

describe("who talks in a subtitle file", () => {
  const vtt = (...payloads: string[]) =>
    `WEBVTT\n\n${payloads
      .map((payload, i) => `00:0${i}.000 --> 00:0${i + 1}.000\n${payload}`)
      .join("\n\n")}`;

  it("is known from the voices of a VTT file", () => {
    const { cues, speakers } = readSubtitles(
      vtt(
        "<v Ben O'Neil>Welcome back.</v>",
        "<v.loud  Anna   &amp; Co. >Thank you",
        "Applause",
        "<v Ben O'Neil>So</v> <i>tell me</i>",
      ),
    );
    expect(cues.map(({ text, speaker }) => [text, speaker])).toEqual([
      ["Welcome back.", 0],
      ["Thank you", 1],
      ["Applause", undefined],
      ["So tell me", 0],
    ]);
    expect(cues[2]).not.toHaveProperty("speaker");
    expect(speakers).toEqual([{ name: "Ben O'Neil" }, { name: "Anna & Co." }]);
  });

  it("stays open where one caption has several voices, or broken ones", () => {
    const { cues, speakers } = readSubtitles(
      vtt(
        "<v Anna>Hi</v> <v Ben>Hello</v>",
        "Well <v Anna>this stays",
        "<v Anna>One</v> <v Anna>person</v>",
      ),
    );
    expect(cues.map(({ text, speaker }) => [text, speaker])).toEqual([
      ["Hi Hello", undefined],
      ["Well <v Anna>this stays", undefined],
      ["One person", 0],
    ]);
    expect(speakers).toEqual([{ name: "Anna" }]);
  });

  it("does not take a number for a name", () => {
    const { cues, speakers } = readSubtitles(
      vtt("<v Speaker 2>One", "<v SPEAKER_01>Two", "<v Speaker 2>Three"),
    );
    expect(cues.map(({ speaker }) => speaker)).toEqual([0, 1, 0]);
    expect(speakers).toBeUndefined();
    const named = readSubtitles(vtt("<v Speaker 1>One", "<v Anna>Two"));
    expect(named.speakers).toEqual([{}, { name: "Anna" }]);
  });

  it.each([true, false])(
    "is known where every caption begins with a name (VTT: %s)",
    (isVtt) => {
      const said = [
        "Anna Smith: Welcome back.",
        "Ben: Thank you: it is good to be here.",
        "Anna Smith : So?",
        "Ben:12 weeks",
      ];
      const file = vtt(...said);
      const { cues, speakers } = readSubtitles(
        isVtt
          ? file
          : file.replace("WEBVTT\n\n", "").replaceAll(".000", ",000"),
      );
      expect(cues.map(({ text, speaker }) => [text, speaker])).toEqual([
        ["Welcome back.", 0],
        ["Thank you: it is good to be here.", 1],
        ["So?", 0],
        ["12 weeks", 1],
      ]);
      expect(speakers).toEqual([{ name: "Anna Smith" }, { name: "Ben" }]);
    },
  );

  it("leaves colons alone that may be a part of what is said", () => {
    const untouched = [
      // Not everybody has a name.
      ["Anna: Hi", "Ben: Hello", "Anna: So", "Remember this"],
      // Three things that are said once.
      ["First: plan", "Second: build", "Third: rest"],
      // Too few to know.
      ["Anna: Hi", "Anna: Hello"],
      // Not even letters.
      ["10: ten", "10: ten", "10: ten"],
    ];
    for (const said of untouched) {
      const { cues, speakers } = readSubtitles(vtt(...said));
      expect(cues.map(({ text }) => text)).toEqual(said);
      expect(cues.some((cue) => "speaker" in cue)).toBe(false);
      expect(speakers).toBeUndefined();
    }
  });

  it("comes from the voices of a file, even if colons look like names", () => {
    const said = [
      "Question: why?",
      "Answer: so",
      "Question: how?",
      "Answer: so",
    ];
    const { cues, speakers } = readSubtitles(
      vtt(
        ...said.map(
          (text, index) => `<v ${index % 2 ? "Ben" : "Anna"}>${text}`,
        ),
      ),
    );
    expect(cues.map(({ text }) => text)).toEqual(said);
    expect(speakers).toEqual([{ name: "Anna" }, { name: "Ben" }]);
  });

  it("goes into a VTT file and comes back", () => {
    const cues = ["One", "Two <3", "Three"].map((text, i) => ({
      id: `cue-${i}`,
      start: i,
      end: i + 1,
      text,
      speaker: i % 2,
    }));
    const speakers = [{ name: "Anna <A> & Co.", color: "#ffffff" }];
    const file = serializeSubtitles(cues, 0, Infinity, true, speakers);
    expect(file).toContain("<v Anna &lt;A&gt; &amp; Co.>One</v>");
    // Whoever has no name yet is somebody else all the same.
    expect(file).toContain("<v Speaker 2>Two &lt;3</v>");
    const again = readSubtitles(file);
    expect(again.cues).toEqual(cues);
    expect(again.speakers).toEqual([{ name: "Anna <A> & Co." }, {}]);
    // SRT has no way to say it.
    expect(serializeSubtitles(cues, 0, Infinity, false, speakers)).toBe(
      serializeSubtitles(cues.map((cue) => ({ ...cue, speaker: undefined }))),
    );
  });

  it("is only said of somebody alone who has a name", () => {
    const cues = [{ id: "a", start: 0, end: 1, text: "Hi", speaker: 0 }];
    expect(serializeSubtitles(cues, 0, 9, true)).not.toContain("<v");
    expect(
      serializeSubtitles(cues, 0, 9, true, [{ name: " Anna\nLee " }]),
    ).toContain("<v Anna Lee>Hi</v>");
  });
});

describe("speech caption segmentation", () => {
  it("groups words into short captions and breaks on sentence boundaries", async () => {
    const { speechChunksToCues } = await import("../src/lib/transcript");
    const words =
      "This is a short sentence. Here is another useful thought.".split(" ");
    const cues = speechChunksToCues(
      words.map((text, i) => ({ text, timestamp: [i * 0.4, (i + 1) * 0.4] })),
      10,
    );
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      start: 0,
      end: 2,
      text: "This is a short sentence.",
    });
    expect(cues[1].text).toBe("Here is another useful thought.");
  });
  it("ends captions where sentences end in other languages, too", async () => {
    const { speechChunksToCues } = await import("../src/lib/transcript");
    for (const [first, second] of [
      ["यह सही है।", "और यह भी"],
      ["राम राम॥", "फिर मिलते हैं"],
      ["ما هذا؟", "هذا جيد"],
      ["یہ ٹھیک ہے۔", "اور یہ بھی"],
      ["これは何？", "いいね"],
    ])
      expect(
        speechChunksToCues(
          `${first} ${second}`.split(" ").map((text, at) => ({
            text,
            timestamp: [at * 0.3, (at + 1) * 0.3],
          })),
          10,
        ).map(({ text }) => text),
      ).toEqual([first, second]);
  });
  it("puts no spaces where a language has none, and counts its letters", async () => {
    const { speechChunksToCues } = await import("../src/lib/transcript");
    const captions = (...texts: string[]) =>
      speechChunksToCues(
        texts.map((text, at) => ({
          text,
          timestamp: [at * 0.4, (at + 1) * 0.4],
        })),
        60,
      ).map(({ text }) => text);
    expect(
      captions(
        "興味を",
        "そそられる",
        "村を",
        "散策するのは",
        "価値が",
        "あります。",
      ),
    ).toEqual(["興味をそそられる村を", "散策するのは価値が", "あります。"]);
    expect(
      captions("我觉得", "这", "毫无", "道理", "；", "显然", "不公平。"),
    ).toEqual(["我觉得这毫无道理；显然", "不公平。"]);
    expect(captions("シュリー・", "シャム", "と", "Next.js", "です")).toEqual([
      "シュリー・シャムと Next.js です",
    ]);
  });
  it("keeps pauses, clamps missing end times, and rejects invalid chunks", async () => {
    const { speechChunksToCues } = await import("../src/lib/transcript");
    const cues = speechChunksToCues(
      [
        { text: "Hello", timestamp: [0, 1] },
        { text: "world", timestamp: [2, 3] },
        { text: "again", timestamp: [3, null] },
        { text: "bad", timestamp: [20, 19] },
      ],
      5,
    );
    expect(cues).toHaveLength(2);
    expect(cues[1]).toMatchObject({ start: 2, end: 5, text: "world again" });
  });
});

describe("caption splitting", () => {
  it("splits text proportionally at an exact playhead and rejects boundaries", async () => {
    const { splitCue } = await import("../src/lib/transcript");
    const cue = { id: "a", start: 2, end: 6, text: "One two three four" };
    expect(splitCue(cue, 4)).toEqual([
      { id: "a", start: 2, end: 4, text: "One two" },
      { id: "a-split", start: 4, end: 6, text: "three four" },
    ]);
    expect(splitCue(cue, 2)).toBeNull();
    expect(splitCue({ ...cue, text: "One" }, 3)).toBeNull();
  });

  it("divides what a caption says in other languages, too", async () => {
    const { reflowCues, splitCue } = await import("../src/lib/transcript");
    const cue = {
      ...{ id: "a", start: 2, end: 6, text: "One two three four" },
      translated: { Spanish: "uno dos tres cuatro", French: "oui" },
    };
    const translated = [
      { Spanish: "uno dos", French: "oui" },
      { Spanish: "tres cuatro", French: "oui" },
    ];
    expect(splitCue(cue, 4)).toMatchObject([
      { text: "One two", translated: translated[0] },
      { text: "three four", translated: translated[1] },
    ]);
    expect(reflowCues([cue], 2)).toMatchObject([
      { text: "One two", translated: translated[0] },
      { text: "three four", translated: translated[1] },
    ]);
    expect(reflowCues([cue], 6)).toEqual([cue]);
  });
});
