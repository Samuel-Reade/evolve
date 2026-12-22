# Watch It Walk

2D creatures made of bones, joints and muscles evolve the ability to walk, in your browser.

**Status: everything below works and is tested on one machine.** It is not deployed yet, and nobody has tried it
on a real phone.

![Generation 0 flops about. Generation 23 is the first to finish, and its walk is shown from the start line to the chequered flag, 9.9 seconds away, and a little past it. On the way, the lab opens beside it](docs/demo.gif)

The first 14 seconds of `?seed=22`, at real speed on an Apple M4. Not every seed learns such a tidy walk: see
[Measured results](#measured-results).

## Run it

```sh
npm install
npm run dev      # the page; add ?seed=42 to repeat a run
npm test         # physics cheats, energy audit, determinism, editor, links
npm run bench    # 20 fresh random seeds, about 3 minutes
npm run bench -- --hills 0.5 --adapt 60    # walkers meet hills
```

## How it works

| Folder | Job |
| --- | --- |
| `src/sim` | Bodies, muscles, brains. Pure TypeScript with no browser or Node APIs. |
| `src/evolve` | Trials, scoring and the genetic algorithm. |
| `src/app/paper` | The look: creatures, hills and ground cut from card. |
| `src/app/lab` | The panel behind *Look inside*. |
| `src/editor` | The drawing being edited, with no knowledge of the page. |
| `src/share` | Packs a creature, its brain and its world into a link, and checks what comes out. |
| `src/app` | The page, and two workers: one evolves flat out, one performs at real speed. |
| `bench` | The 20-seed benchmark. |

- **Body.** Joints are point masses and bones are rigid links, solved 240 times a second. A joint can also be
  pinned part-way along a bone, so a leg can swing from the middle of a back that stays stiff.
  Muscles join bone midpoints. They have limited force, speed and range, and respond with a 60 ms lag.
- **Brain.** A network with one hidden layer of 8 runs 30 times a second. It senses an inner clock,
  body tilt, foot contact and muscle stretch. Its weights and clock speed all evolve.
- **Evolution.** 100 creatures on 4 islands. The best survive, the rest are mutated children of
  tournament winners. When progress stops, every island but the best is refilled with newcomers.

## The race

The finish line is 10 body lengths away and there are 20 seconds to reach it. Until someone finishes, the farthest
is best. After that, the fastest is. Both come down to one number, the average speed over the course. The page
shows the record since the world last changed. Evolution runs ahead of the stage, so a time goes up only when a
creature is seen to set it.

A time counts only if the creature is still up 2 seconds after the line. Without that rule, the first champion I
looked at threw itself across the line and landed on its face. The code that judges a trial also runs the stage,
so what you watch is what was scored. On stage they walk on for one body length past the line, to a
few scraps of thrown card, before the next round.

No gait is scripted, but the score has opinions. It is average speed, reduced for scraping
knees, for legs that never take turns, for wasted effort, and for quitting: falling on the head, or
gaining less than 0.15 body lengths in 2.5 seconds. With distance alone, evolution found knee-crawling
and skipping instead of walking. Before quitting had a cost, champions on hills and gaps walked a
little way and then sat down on their tails. So the creature that evolution likes best is not always the one
that holds the record.

## Earlier tries

The stage keeps up with evolution: each round, the best so far sets off with ten of the crowd. *Earlier tries* goes
back. Its slider runs from the first try to the latest, with one stop for every brain that ever held the record, and
each performs again by itself. These are the real brains, run again in the world as it is now, and not recordings.

## Choosing a creature

The page opens on three cards: Strider, Scout, or build your own from a blank page. A copied link or a `?seed=`
skips them and goes straight to its run (a seed runs Strider).

## Drawing your own

Draw bones, stretch muscles between them and press *Watch it learn*. Whatever the creature is drawn
standing on counts as its feet, and the highest joint becomes the head unless you choose another. A
creature with no legs, such as a worm or a hoop, has no head and may touch the ground anywhere.

Whatever looks joined is joined. A bone that ends on the card around a joint joins it, one that ends on the side of
another bone is pinned there, and two loose pieces that cross are pinned where they cross, in whatever order they
were drawn. While you drag, yellow rings show what a stroke will join. A part that is still loose is ringed in red.

The editor tries each muscle before it lets a drawing go. A rigid triangle, or a worm drawn perfectly
flat, has nothing its muscles can bend and could never learn.

## Links

*Copy link* puts the drawing, the brain (every weight exactly), the world and the seed into the part of
the address after `#`, which browsers do not send to the server. A Strider's link is about 1,000 characters.
The brain in it walks exactly as it did when it was copied, then goes on learning. Its rivals start from
scratch, so the evolution that follows is a new one. Links are treated as hostile input: a damaged or
doctored one is refused with a message.

## Look inside

*Look inside* opens the lab beside the creatures, and the world sliders keep working.

- **Its brain, thinking.** The network of whoever is on stage, live, wired to the body it drives. Red signals push
  the next cell up or a muscle longer, blue ones the opposite. Point at a cell to see what it does.
- **How far, then how fast.** The best and the typical (median) result in each generation, marked wherever the
  world changed or newcomers arrived. The scale is average speed, labelled with distances up to the finish line and
  with times above it. Like the header, it waits for a result to be seen on stage before showing it.
- **Family tree.** Everyone alive, traced back through their mothers, across the four islands. Pick any
  ancestor of the best so far to see it walk, with its own brain on view.

`src/evolve/pedigree.ts` keeps the tree. It only watches, and a test checks that evolution goes the same way
without it. It forgets anyone who left no descendants, apart from a few "fossils" that show the families that
lost: about 400 creatures are remembered out of 11,000 born in 120 generations.

## Cut from paper

Nothing is hand-animated and there are no sprites. The simulation says where each joint is, and
`src/app/paper` hangs pieces of card on them. Every piece is a real part of the body: a bone, a triangle
of bones that brace each other, a joint (the brass pins) or a muscle (the red threads).

Creatures drawn in the editor get the same treatment. Whatever swings from the body and reaches a foot
is a leg, the nearer one of a pair goes in front, and the rest is body. Edges are roughened from fixed
numbers, so a creature is cut the same way every time.

If your system asks for less motion, the walks are shown as rows of still poses, with a button to play them.

The lettering is [Shantell Sans](https://github.com/arrowtype/shantell-sans), bundled under the SIL Open Font
License (`src/app/fonts/OFL.txt`).

## Changing the world

Four sliders change gravity, ice, hills and gaps while evolution runs. Nobody is replaced: the same
creatures are re-tested in the new world, and those that cope best breed. Gravity and ice change under
moving feet. New ground sends everyone back to the start line. Evolution depends only on the seed and
on the generation at which each change arrives, so a run with the same changes repeats exactly.

The ground is a line of straight segments. Joints touch its faces and corners, and bones touch its
corners, so a shin cannot pass through the lip of a gap.

Creatures cannot see the ground ahead. Giving them eyes (two inputs reading the ground's height)
was tried and dropped: the same creatures did no better with eyes than with them covered.

## Keeping it honest

`npm test` checks that no creature can:

- **gain energy from nowhere.** An audit compares mechanical energy with muscle work at every step.
  The tests also plant two cheats to prove that the audit catches them;
- **vibrate along the floor.** Shaking muscles at 15 to 120 Hz gets no farther than toppling over;
- **launch itself.** The best of 200 random two-pose jumps must rise less than a quarter of a body length;
- **dive over the finish line.** A creature that falls within 2 seconds of crossing gets no time;
- **move without friction,** or creep while lying still;
- **cheat on rough ground.** The energy audit runs again on hills and gaps, with ice and double gravity,
  along with checks that no joint or bone enters the earth.

## Measured results

Apple M4, Node 26. Times are CPU time on one core, which equals waiting time on an idle machine.
"5 body lengths" means going that far in a trial without falling or sitting down. "Finished" means crossing the line,
10 body lengths away, within the 20 seconds and staying up. Ranges are worst / median / best.

### Learning from nothing, on flat ground

| | Strider (starter, 2 legs) | Strider, other seeds | Scout (4 legs) |
| --- | --- | --- | --- |
| Seeds reaching 5 body lengths within 2 minutes | **20 of 20** | **20 of 20** | 8 of 8 |
| Time to get there, median / worst | 2.1 s / 14.9 s | 2.1 s / 12.6 s | 2.2 s / 4.7 s |
| Seeds with a finisher within 2 minutes | 20 of 20 | 20 of 20 | 8 of 8 |
| Time to the first finish, median / worst | 13.8 s / 44.3 s | 18.9 s / 84.1 s | 6.5 s / 17.5 s |
| Record time over the course | 19.5 / 14.5 / 8.5 s | 19.7 / 15.9 / 8.1 s | 16.8 / 10.0 / 7.8 s |
| Legs barely take turns | 4 of 20 | 6 of 20 | 0 of 8 |
| Still walking after 60 s | 4 of 20 | 10 of 20 | 3 of 8 |

The target was 5 body lengths on 18 of 20 seeds. These times need the machine to itself: the same seeds took about
twice as long on the same laptop when it was slowed down overnight, and 3 of the 40 then had no finisher in time.

### The price of taking turns

The easiest way to finish is to shuffle, with one leg always in front. A steeper penalty for that gives
better-looking walks, but they take longer to find and do not last as long. On the same 40 Strider seeds:

| Most a shuffler can lose | Legs barely take turns | Seeds with a finisher | Time to the first finish, median | Still walking after 60 s |
| --- | --- | --- | --- | --- |
| 80% of its score | 28 of 40 | 39 of 40 | 9.3 s and 6.5 s | 30 of 40 |
| **95%, in use** | 10 of 40 | 40 of 40 | 13.8 s and 18.9 s | 14 of 40 |

### Drawing

60 frames a second with evolution running, in Chrome on the M4, at desktop and phone sizes, with the lab open or
shut. In 6 seconds of each, no frame was late. The drawing code takes at most 0.4 ms in a typical frame (95% under
0.8 ms). Real phones have not been timed.

### Walkers meeting a new world

Eight Striders evolved for 40 generations on flat Earth. Then the world changed and they had 30 s to adapt.
Distances stop at the finish line, 10 body lengths away.

| World | Median distance at the change | After 30 s | Reached 5 body lengths, still up | Finished |
| --- | --- | --- | --- | --- |
| Low gravity (0.2 g) | 4.2 | 10.0 / 10.0 / 10.0 | 8 of 8 | 8 of 8 |
| Full ice | 0.1 | 6.4 / 9.2 / 10.0 | 8 of 8 | 4 of 8 |
| Hills, half way up the slider | 3.8 | 6.2 / 9.3 / 10.0 | 4 of 8 | 2 of 8 |
| Gaps, half way | 3.4 | 5.2 / 7.3 / 10.0 | 2 of 8 | 2 of 8 |
| Double gravity | 0.6 | 2.7 / 4.2 / 10.0 | 2 of 8 | 1 of 8 |
| Hills and gaps, both at maximum | 2.6 | 3.9 / 4.3 / 5.7 | 0 of 8 | 0 of 8 |

To repeat them:

```sh
npm run bench -- --generations 60 --master 1147172808    # then --master 2108412402 for the second column
npm run bench -- --creature Scout --seeds 8 --generations 40 --master 166789422
npm run bench -- --master 2026 --seeds 8 --adapt 40 --limit 30 --generations 9999 --hills 0.5
# or --gaps 0.5, --friction 0.045, --gravity 19.62, --gravity 1.962, --hills 1 --gaps 1
```

### What did not help

Some Strider seeds stall early and need newcomers to get going again. These changes were meant to help them, and were
dropped. They were measured before there was a finish line, when a trial lasted 12 seconds, and have not been repeated.
Four times the brains had reached 5 body lengths on 24 of 24 seeds in a first, smaller trial.

| Change | Seeds reaching 5 body lengths within 60 s | Without it |
| --- | --- | --- |
| Four times as many random brains at the start | 70 of 80 | 75 of 80 |
| Ten times as many | 78 of 80, but the page opens later | 75 of 80 |
| Restarting each island on its own | 23 of 24 | 23 of 24 |
| A smaller penalty for falling late, with four times the brains | 70 of 80 | 75 of 80 |

Three other rules for when and where to send newcomers were tried on 27 seeds that had stalled. All of them, and the
present rule, rescued 26.

## Limitations

- **Hard worlds stay hard.** After 30 s, 6 of 8 Striders still cannot cover 5 body lengths and stay up in double
  gravity, and none can with hills and gaps both at their maximum.
- **Rough ground still ends most walks early.** With hills or gaps half way up, 10 of the 16 record holders in the
  table above fall or give up before the end. On full ice all 8 stay up, but all 8 shuffle.
- **The favourite is not always the record holder.** Selection prefers tidy gaits, so evolution can breed from a
  slower creature than the one with the best time.
- **Gaits are fitted to the course.** Only 14 of 40 Strider record holders keep walking for a full minute.
- **Feet slip, some shuffle and some scrape.** 10 of 40 Strider record holders barely alternate their legs. The worst
  touched the ground with something other than a foot for 51% of its trial.
- **Contacts are not perfect.** Landings can return up to about 2% of the energy needed to lift a creature by
  its own length (tests cap it at 2.5%). In about 1,500 random tangles of bones, more than half with pins, three
  went over that cap, the worst at 4.7%. A body balanced on a corner can creep by up to 3 mm a second.
- **Simplified bodies.** Limbs pass through each other, bone mass sits at the joints, and muscles push as well as pull.
- **Not measured on a slower laptop or a phone.**

## Licence

[MIT](LICENSE). The font is under its own licence, the SIL Open Font License (`src/app/fonts/OFL.txt`).
