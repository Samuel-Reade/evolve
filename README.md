# Watch It Walk

Paper creatures that teach themselves to walk, in your browser.

**Try it: [watchitwalk.com](https://watchitwalk.com)**

![A paper creature flops about in generation 0, then walks to the finish line in generation 23](docs/demo.gif)

Nobody animates the walking. Each creature is a few bones, joints and muscles run by a tiny neural network. A hundred
of them try to walk, the best ones have slightly mutated children, and the children try again. At first they
mostly fall over. Within a minute or so, one of them usually reaches the finish line.

You can:

- **Draw your own.** Sketch some bones, stretch muscles between them and see what it learns.
- **Mess with the world.** Change the gravity, or add ice, hills and gaps while they're walking.
- **Look inside.** Watch the brain working and trace the family tree.
- **Go back** to the earlier, worse attempts.
- **Share a creature.** *Copy link* packs its body, brain and world into the URL.

## Run it yourself

```sh
npm install
npm run dev      # add ?seed=42 to the address to repeat a run
npm test
npm run bench    # 20 random seeds, about 3 minutes
```

It's plain TypeScript with no runtime dependencies. The physics is in `src/sim`, the evolution in `src/evolve`
and the page in `src/app`.

## Evolution cheats

The score is mostly speed, but speed alone got me knee-crawling and skipping. One early champion won by throwing
itself over the line and landing on its face. So scraping knees, shuffling and giving up now cost points, and a time
only counts if the creature is still upright two seconds later. The tests also check that nothing gets free energy
from a physics bug.

## How well does it work?

In 40 test runs of Strider, the two-legged starter, every one produced a finisher within two minutes. The median
was 14 to 19 seconds on an Apple M4.

It's not perfect:

- About a quarter of the winning Striders shuffle instead of taking proper turns with their legs.
- Most fall over eventually if you let them walk for a full minute.
- Steep hills and big gaps together are still too hard for them.
- I haven't measured how it runs on phones or slower laptops.

## Licence

[MIT](LICENSE). The lettering is [Shantell Sans](https://github.com/arrowtype/shantell-sans), under the
[SIL Open Font License](src/app/fonts/OFL.txt).
