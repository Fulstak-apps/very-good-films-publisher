# Scene-first Reel trial

On new eligible videos, publish short copy rather than catalog synopsis. A
reviewed scene hook goes first, then the verified film or show title and year.
With no scene review, use the verified title/year only instead of guessing what
happens. Existing posts and older in-flight media containers are not edited.

The next 14 confirmed Instagram posts are the trial cohort. The target is
8 awkward/funny, 4 nostalgic and 2 emotional. Among approved, eligible clips,
prefer reviewed entries, then lanes still due, then the underrepresented
duration group: 25–40 seconds or 41–90 seconds. The scheduler does not recut
existing media, lower identity or provenance gates, wait on a missing category,
or increase posting pace. A clip without a scene review counts as unclassified,
not as a successful fit for the proposed mix.

## Review a candidate

Review the exact finished asset (including its audio and full frame), make sure
the first beat makes sense, and document a brief original line explaining the
moment rather than copying its source caption. In `config/brand.json` under
`scene_first.reviews`, key the entry by the formatted video's exact SHA-256.
Use `verified: true`, `hook`, and `lane` (`awkward`, `nostalgia`, or
`emotion`). Optionally set `cover_offset_ms` to a verified frame in the clip.
Invalid/out-of-range offsets are omitted from the Meta create call. Different
video edits have a different SHA-256 and must be assessed separately.

After each trial post has at least 24 hours, compare shares and follows per
1,000 views, and average watch time when available in Instagram Insights.
Use the same age window for both duration bands. Do not read blank Insights as
zero. The publisher records confirmed Instagram IDs, publication time,
and the editorial lane when reviewed. It does not upload analytics or add new
permissions. Rights, pause, pacing, and duplicate checks are unchanged.
