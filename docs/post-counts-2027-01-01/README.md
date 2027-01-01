# Posts ordered one too many: three cases, nothing changed yet

Written 1 Jan 2027. **No code was changed: prices are the owner's decision.** The sums were worked out by hand from the engine's code (2026.12.31). `measure.mjs` beside this file would check them on the real engine, but it has never run.

In all three cases too much is ordered, never too little. Each extra post brings its cap and its concrete, and on chain link its bands.

## A. A gate hard against an end or a corner, on a short side (older than 31 Dec)

Twelve feet of fence, a post every 8 ft, a 4 ft gate right at the house:

    house
      |==gate==|----------------|
      0        4                12
    post      post             post        3 posts stand, 4 are ordered

The post at the house is the end of the fence and also the gate's post. The engine orders it twice: once as an end, once with the gate. On a longer side this puts itself right, because one line post fewer is ordered. Here there is no line post left to take off, and the count stops at zero.

| Drawing (post every 8 ft) | Standing | Ordered now | After |
|---|---|---|---|
| 12 ft, 4 ft gate at the house | 3 | 4 | 3 |
| 12 ft, gate in the middle | 4 | 4 | 4 |
| 28 ft, gate at the house | 5 | 5 | 5 |
| 16 ft, a 4 ft gate at each end | 4 | **6** | 4 |
| 4 ft side that is all gate | 2 | 4 | 2 |
| 12 ft, gate that latches to the wall at the end | 2 | 3 | 2 |
| 10 x 10 ft chain link kennel, posts at 10 ft, gate in a corner | 5 | 6 | 5 |
| the same kennel, gate in the middle of a side | 6 | 6 | 6 |

## B. Two gates drawn a finger's width apart (new with 31 Dec)

Forty feet, two 4 ft gates, their middles at 10 and 14.3 ft. Between them are 0.3 ft, about 4 inches, which nobody builds as fence:

    |--------|==gate==|.|==gate==|--------|--------|--------|
    0        8        12 12.3    16.3     24.3     32.3     40

The engine gives those 4 inches a section of their own. 8 posts are ordered; with the gap closed it is 7, as it was before 31 Dec. A gap under half a foot is already closed between a gate and the end of a side, but not between two gates.

## C. A round fence with no corner, and a gate (rare)

The count starts at the first point that was tapped, as if a post had to stand there. The piece of fence that runs through that point is counted as two, and rounding each up can add a post. Example: 50 ft round, a 4 ft gate opposite the first point: 23 + 23 ft is 3 + 3 sections, where the one piece of 46 ft is 6. Equal here. With the gate at 20 to 24 ft it is 20 + 26 ft, 3 + 4 = 7 against 6: one post too many.

## The shared price examples

By reading the recorded figures of all 93: **none would move.**
- A needs a drawn side with a gate and no line post left. The seven examples with no line post are gates without any fence, or have no gate.
- B needs two gates on one side with 0.04 to 0.5 ft between them. There are none; the only two that are close (`drawn-posts-piece-by-piece`, third run) overlap.
- C needs a closed loop without a corner that has a gate. Every loop with a gate has corners.

Every example carries the engine's version, so all are written again when it is raised. New examples to add: the first, fourth and last but one rows of the table, and the drawing of B.

## What the owner has to say

1. Yes or no to A, B and C. Quotes already saved keep their lines until their drawing changes.
2. For A: **which post comes off the bill?** The one that is an end and a gate post in one can be bought as either. The change below takes off the end post (or the corner post, when there is no end) and keeps the gate's own two.

## The exact change

Both copies in one commit, with the version raised in both and the examples written again by the Kotlin side (`ParityFixtureWriter`), then `node scripts/check-parity.mjs`.

**A, `supabase/functions/_shared/pricing/takeoff.ts`**, `computePostCounts`: a last parameter `drawn = false`; `cornerPosts` and `endPosts` become `let`; after the line that sets `linePosts`:

```ts
if (drawn && gateCount > 0 && hasFenceLineForPosts) {
  const needed = bays + (endPosts === 0 ? 0 : 1) - gateCount;
  const shared = coerceAtLeast(cornerPosts + endPosts - needed, 0);
  const offEnds = Math.min(shared, endPosts);
  endPosts -= offEnds;
  cornerPosts -= Math.min(shared - offEnds, cornerPosts);
}
```

`suggestQuantities` passes `run.fenceType !== "UNIVERSAL" && geometry.segments.length > 0`. Typed footage must stay out: nobody has said where its gate stands, and a gate in the middle needs the post.

**A, `EstimateEngine.kt`**, `computePostCounts`: the same, with `drawn: Boolean = false`, `var cornerPosts`, `var endPosts`, `minOf` and `coerceAtLeast(0)`; the caller passes `run.fenceType != FenceType.UNIVERSAL && geometry.segments.isNotEmpty()`. The terminal posts in the `PostCounts(...)` it builds follow by themselves.

**B, `geometry.ts` and `StraightStretch.kt`**, `piecesBetweenPosts`: the first of the two checks (the piece before a gate) asks for `MIN_PIECE_FT` in place of `SAME_MARK_FT`. The crew's tape marks must close the same gap, or the phone says the marks need more posts than the estimate: `PostLayout.kt` and its twin `website/js/lib/post-layout.mjs`.

**C, the same function**, before it returns:

```ts
if (out.length > 1 && geometry.cornerCount === 0 && enclosesLoop(points.length, closedLoop)) {
  out[0] = f32(out[0] + (out.pop() as number));
}
```

In Kotlin: `if (out.size > 1 && geometry.cornerCount == 0 && enclosesLoop(points.size, closedLoop)) out[0] += out.removeAt(out.lastIndex)`. It is right only when a piece really runs through the first point; a gate standing exactly on that point has to be left out of it. The layouts need the same.

**Not worked out:** a gate against an end that is joined to another side (the join takes a post off as well, so the two together could take off one too many), and a gate that is "in the line, with the fence carrying on to a wall" on a short side. Both need an example before the change goes in.
