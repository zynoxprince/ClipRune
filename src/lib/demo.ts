import { createProject } from "./types";
export function demoProject() {
  const p = createProject(
    "A different kind of creative workflow",
    72,
    "ClipRune sample",
    1920,
    1080,
  );
  p.demo = true;
  p.cues = [
    [0, 5, "The best ideas rarely arrive fully formed."],
    [
      5,
      11,
      "They start with a question. A small observation. Something you cannot stop thinking about.",
    ],
    [
      11,
      17,
      "For years, I thought being creative meant waiting for inspiration.",
    ],
    [
      17,
      23,
      "But the real shift happened when I stopped waiting and started making.",
    ],
    [23, 29, "One idea. One small experiment. Every single day."],
    [
      29,
      35,
      "You do not need a perfect studio or a thousand followers to begin.",
    ],
    [35, 41, "You need the courage to make something that might not work."],
    [
      41,
      47,
      "Because the first version is not the final version. It is the conversation starter.",
    ],
    [47, 53, "Make it. Share it. Listen. Then make it a little better."],
    [53, 59, "The people who grow are not the people who never fail."],
    [
      59,
      65,
      "They are the people who stay curious long enough to learn from it.",
    ],
    [
      65,
      72,
      "So here is your permission to start small. Your next great idea is already in motion.",
    ],
  ].map(([start, end, text], i) => ({
    id: `demo-${i}`,
    start: Number(start),
    end: Number(end),
    text: String(text),
  }));
  p.clips = [
    {
      id: "demo-clip-1",
      title: "Stop waiting for inspiration",
      start: 11,
      end: 35,
      score: 94,
      reason:
        "A relatable belief, a clear turning point, and a practical takeaway.",
      hook: "Creativity is a practice, not a lightning strike.",
    },
    {
      id: "demo-clip-2",
      title: "Your first version is a conversation starter",
      start: 35,
      end: 53,
      score: 89,
      reason: "Reframes perfectionism with a concise, repeatable process.",
      hook: "The first version only needs to start something.",
    },
    {
      id: "demo-clip-3",
      title: "Permission to start small",
      start: 53,
      end: 72,
      score: 86,
      reason: "An encouraging standalone ending with a clear call to action.",
      hook: "Stay curious. Start small.",
    },
  ];
  return p;
}
