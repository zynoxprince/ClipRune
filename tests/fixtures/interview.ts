import type { Cue } from "@/lib/types";

/** A made-up interview: "speaker|sentence", and "---" for a change of topic. */
const TALK = `0|Hey everyone, welcome back to the show.
0|Uh, today I'm sitting down with somebody I've wanted to have on for a long time.
0|How are you doing?
1|I'm good, yeah.
1|Thanks for having me.
0|Did you find the place okay?
1|Yeah, the parking was a bit of an adventure.
0|It always is.
0|Okay, so let's get into it.
0|How did you get your first ten customers?
1|So, honestly, I walked into forty shops in one week and I got thrown out of most of them.
1|But three of them said yes.
1|And those three told their friends.
1|People think you need a launch.
1|You don't need a launch, you need three people who would be upset if you disappeared.
1|That's how it started.
0|I love that.
0|Um, and then what happened?
1|Then it went quiet for a while, which was scary.
1|We had some money saved.
1|It was okay.
---
0|Let me ask you about pricing, because I know you have opinions.
1|I do, yeah.
1|The biggest mistake I ever made was charging nine dollars a month.
1|Nine dollars.
1|You know who shows up when you charge nine dollars? People who want everything and stay for two weeks.
1|We doubled the price and lost four percent of our customers.
1|Four percent!
1|And the support tickets dropped by half.
1|So if you are scared to raise your price, remember that the customers you lose are usually the ones that cost you the most.
0|That is wild.
0|Yeah.
0|I mean, I have the same thing with my newsletter.
0|It's, uh, it's a similar story, but I don't want to go too deep into it right now.
---
0|Do you have a morning routine?
1|Um, not really.
1|I have two kids so the routine is whatever they decide.
0|Ha, right.
1|I drink a coffee and I hope for the best.
0|Same here.
---
0|What would you tell somebody who wants to quit their job tomorrow?
1|Don't.
1|Never quit your job because you are angry on a Tuesday.
1|Quit when you have six months of money and one customer who already pays you.
1|I quit with nothing, and I spent the first year making decisions out of fear.
1|Fear makes you say yes to every bad client.
1|That's why the money matters. It's not about comfort, it's about being able to say no.
0|Being able to say no.
0|I like that.
1|Yeah, it changed everything for me.
---
1|The thing nobody tells you about hiring is that your first employee copies your worst habits.
1|I answered emails at midnight, so she answered emails at midnight.
1|I skipped lunch, so she skipped lunch.
1|After eight months she burned out, and that one is on me.
1|Now I leave the office at five, and I make sure that people see me leave.
1|The lesson is that people do what you do, not what you say.
0|Wow.
0|How long did it take you to figure that out?
1|Too long.
---
0|So, uh, where can people find you?
1|I'm on most platforms, it's just my name.
0|We'll put the links below.
0|Thanks so much for coming on.
1|Thank you, this was fun.`;

/** The interview as timed captions, spoken at an ordinary pace. */
export function interview(): { cues: Cue[]; duration: number } {
  const cues: Cue[] = [];
  let time = 1.2;
  for (const line of TALK.split("\n")) {
    if (line === "---") {
      time += 3.4;
      continue;
    }
    const [speaker, text] = line.split("|");
    const length = Math.max(0.7, text.split(/\s+/).length / 2.7);
    cues.push({
      id: `c${cues.length}`,
      start: Number(time.toFixed(2)),
      end: Number((time + length).toFixed(2)),
      speaker: Number(speaker),
      text,
    });
    time += length + (cues.length % 4 === 0 ? 0.6 : 0.25);
  }
  return { cues, duration: time + 2 };
}
