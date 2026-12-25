---
title: Merry Christmas! Vize v1 alpha is out
description: Hi, ubugeeei here. Vize v1 alpha is out. What it covers, who uses it, a year in numbers, and my plans for v1 and v2.
---

# Merry Christmas! Vize v1 alpha is out

<div class="blog-post-meta">
  <span class="blog-meta-chip">
    <span>
      <span class="blog-meta-label">Published</span>
      <span class="blog-meta-value">2026-12-25</span>
    </span>
  </span>
  <a class="blog-author-card" href="https://github.com/ubugeeei">
    <img src="https://github.com/ubugeeei.png" alt="ubugeeei" />
    <span class="blog-author-text">
      <span class="blog-meta-label">Written by</span>
      <span class="blog-meta-value">ubugeeei</span>
    </span>
  </a>
</div>

![Vize v1 alpha. Merry Christmas.](/blog/vize-v1-alpha.webp)

Hi everyone, ubugeeei here. Merry Christmas! 🎄

Vize **v1.0.0-alpha** is out.

The first commit was on December 27 last year, so Vize turns one in two days. I started it alone,
and a year later companies run it in their CI. That is thanks to everyone who tried it and reported what
went wrong. Thank you.

```bash
npm install -D vize@alpha @vizejs/vite-plugin@alpha
```

This post covers what the alpha supports, who is using Vize, the past year in numbers, and what comes next.

## What you get

Vize is a toolchain for Vue. The compiler, type checker, linter, formatter and language server
share one parser and one analysis. You do not have to take all of it. Install
only the parts you need.

| Tool                         | Vue            | In this alpha                                             |
| ---------------------------- | -------------- | --------------------------------------------------------- |
| SFC compiler and Vite plugin | 3.x            | Alpha-supported                                           |
| ... with Vue 2.7             | 2.7            | Alpha-supported, compiled by Vue's own compiler           |
| ... with Vapor               | 3.6 and newer  | Experimental                                              |
| Nuxt module                  | Nuxt 2, 3, 4   | Compatibility preview                                     |
| Type checking (`vize check`) | 2.7 and 3.x    | Alpha-supported                                           |
| Linter (385 rules)           | 2.7 and 3.x    | CLI alpha-supported, Oxlint integration experimental      |
| Formatter                    | 2.7 and 3.x    | Experimental                                              |
| Language server and editors  | 2.7 and 3.x    | Experimental                                              |
| Musea (component gallery)    | 2.7 and 3.x    | Experimental                                              |

It runs on macOS, Linux and Windows, x64 and arm64. You need Node.js 22 or newer.

I have no plan to drop older versions. With TypeScript below 7.1, use `vize check`. With Vue below 3, set
`vue.version` to the line you are on. From TypeScript 7.1 on, I recommend the content mapper, which comes next.
The content mapper does not read `vue.version`. For Vue 2.7, set `vueCompilerOptions.target` to `2.7` in the
tsconfig instead.

It is an alpha, so there will be breaking changes before v1. I will write them in the release
notes. What each package promises is on the [stability page](../../stability.md).

## TypeScript 7.1 and Bun 1.5

Two releases last week matter for Vue tools.

[TypeScript 7.1](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/) came out on
December 17 with content mappers. You can now teach `tsc` how to read files that are not TypeScript,
like `.vue`. The next day [Bun 1.5](https://bun.com/blog/bun-v1.5) came out with `bun check`, and it
supports content mappers as well.

Vize has a content mapper. Put this in `tsconfig.json`, and `tsc`, `tsrs` and `bun check` can all check
your `.vue` files.

```json
{
  "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]
}
```

```bash
npx tsc --runExternalCode --noEmit
npx tsrs --runExternalCode --noEmit
bun check --no-script --runExternalCode
```

If your root `tsconfig.json` only lists `references`, as create-vue sets it up, the root checks no files
and referenced projects do not inherit its settings. Put `contentMappers`, and for Vue 2.7 also
`vueCompilerOptions.target`, in `tsconfig.app.json` or a base config it extends, and run
`tsc -b --runExternalCode` or `tsc --runExternalCode --noEmit -p tsconfig.app.json`. The
[content mapper guide](../../guide/content-mapper.md#project-references-solution-style-tsconfig) has the details.

On 15,000 generated SFCs, `tsrs` took 1.77 s, `tsc` 2.55 s, `bun check` 3.13 s and `vue-tsc` 262 s.
Those are generated files, so please read [how it was measured](../../benchmarks.md) too. If you use
Bun, I wrote a [guide](../../guide/bun.md).

## The people using it

### n8n

[n8n](https://github.com/n8n-io/n8n) uses Vize for all of its frontend Vue packages. In November they
[moved from ESLint to Oxlint and Vize](https://github.com/n8n-io/n8n/pull/43612). On December 17 they
moved type checking for every Vue package to Vize and
[removed `vue-tsc` from the repository](https://github.com/n8n-io/n8n/pull/47800). Five days after
TypeScript 7.1 came out, they were already on
[`tsc` with the Vize content mapper](https://github.com/n8n-io/n8n/pull/48204).

### Studio

miyaoka wrote about
[replacing `vue-tsc` with Vize and tsrs](https://zenn.dev/studio/articles/vue-typecheck-vize-tsrs)
(in Japanese). The median time of their CI type-check job went from 570 to 123 seconds. Before the post,
miyaoka also sent 13 detailed bug reports.

### ANDPAD

naoki-haba wrote
[a post about their Nuxt 4 app](https://tech.andpad.co.jp/entry/2026/11/30/100000) (in Japanese). The
median CI step went from 34 to 9.5 seconds. It also explains how they checked a prerelease tool before
using it in CI, which is useful if you are considering the same.

### LIXIL

W wrote about [type checking six Nuxt apps with Vize and tsrs](https://digital.lixil.com/tech/entry/2026/12/14/170000)
(in Japanese). In the app with the most `.vue` files, 244 of them, the median went from 14.49 to 0.54
seconds, not counting `nuxt prepare`. W looked into every difference from `vue-tsc` and reported each one
with a minimal reproduction. All the bugs in the post are fixed. They adopted only the type
checking, and the post also says why they did not take linting and builds.

### Mates

This is where I work, and we use Vize. We
[wrote about replacing `vue-tsc` with tsrs and Vize](https://eng.mates.education/blog/b-vue-typecheck-tsrs-vize-content-mapper/).

### Frontend & PHP Conference Hokkaido 2026

n13u and the team built [the conference website](https://github.com/frontend-phpcon-do/frontend-phpcon-do-website)
with Nuxt and Vize. That was in June, when Vize was still unstable. They reported bugs as they
found them and took the site to production.
[n13u's blog](https://www.n13u.dev/ja/blog/detail/nYZKQ3UmslmWfXaP) has the story (in Japanese).

### Misskey and VOICEVOX

Some people test Vize on large open-source apps. These two have not adopted it. They are trying it out.

On [Misskey](https://github.com/misskey-dev/misskey), kakkokari-gtyih has been testing from early on. It
began with [reports about the compiler and the Vite plugin](https://github.com/ubugeeei-prod/vize/discussions/71),
and now there are open pull requests for [type checking](https://github.com/misskey-dev/misskey/pull/18109)
and [linting](https://github.com/misskey-dev/misskey/pull/17935).

On [VOICEVOX](https://github.com/VOICEVOX/voicevox), sevenc-nanashi is
[experimenting with building the editor](https://github.com/VOICEVOX/voicevox/pull/3112). The compiler
bugs it turned up are in [this report](https://github.com/ubugeeei-prod/vize/discussions/955).

### Reviews

RyutaroYako at Unique Vision [tried Vize on a real product](https://zenn.dev/uniquevision/articles/4359e64b17b028)
in July, and hayayanai at Mobile Factory
[tested template linting](https://tech.mobilefactory.jp/entry/2026/07/16/150000) (both in Japanese). Both
also cover what was missing, which I use as a reference.

There are also tools built on top of Vize, like [Volt](https://hexdocs.pm/volt/readme.html) for Elixir.

If you use Vize somewhere, please tell me.

## A year in numbers

As of December 25, 2026:

|                      |  Total | Last 30 days |
| -------------------- | -----: | -----------: |
| Commits              | 14,580 |        3,475 |
| Pull requests merged | 10,344 |        1,132 |
| Issues closed        |  3,744 |          321 |
| GitHub releases      |    861 |              |

Besides me, 78 people opened an issue or a pull request. They sent 780 issues, and 776 of those are
closed. 25 people had code merged, in 133 pull requests.

![npm downloads per month and total GitHub stars](/blog/vize-v1-alpha-growth-en.svg)

Downloads of `vize` on npm went from 2,273 in February to 253,113 in November. CI is included in that
count. The repository has 972 stars on GitHub.

The code is now about 1.87 million lines of Rust and 1.01 million lines of TypeScript, with tests and
without blank lines and comments. There are about 52,000 tests, each counted once: 28,000 in Rust and
24,000 in TypeScript. They compare against about 4,900 snapshot files, and they also use 150 real, public
Vue projects.

## The people behind it

[Blacksmith](https://www.blacksmith.sh/) provides the CI runners and Testboxes. Most of the checks for the
pull requests above, and the benchmarks, run on them.

[Evan You](https://github.com/yyx990803), the creator of Vue, supports me on GitHub Sponsors. That
is a real encouragement.

Anthropic supports Vize through [Claude for Open Source](https://claude.com/contact-sales/claude-for-oss),
and OpenAI did through [Codex for Open Source](https://openai.com/form/codex-for-oss/) until September 2026.

It is hard for open source to become sustainable on its own. In my case, my job at
[Mates](https://eng.mates.education/) gives me enough income and stability to live on. Having that solved
makes a very big difference.

Thank you to everyone who supports me on [GitHub Sponsors](https://github.com/sponsors/ubugeeei).

kazupon, danielroe, jabelic, sisshiki1969, tsukuha, ren-yamanashi, naokihaba, serkodev,
yyx990803, hyfdev, ryoppippi, km-tr, bencodezen, odanado, aipacommander, syumai,
h-a-n-a, antfu, drumath2237, humiyan02, YuheiFUJITA, rymiyamoto, Mini-ghost, vrtmrz,
ZENRAH, RyutaroYako, mozumasu, liangmiQwQ

Thank you to everyone who sent an issue or a pull request.

2nofa11, 39la, Aaron-Pool, abby-djodjonx, alexzhang1030, amir-rezaei, AndreyYolkin, Anoesj,
AntonOfTheWoods, AveSatanism, BryanLucas7, bryanlundberg, btfash-believer-1976, chan-mai, dannote, daugvinasr,
dmnlk, escaton, FLPPPPPP, Hal-Spidernight, hdiaz-tsyl, Hebilicious, HigherOrderLogic, huudev,
ifer47, IlyaSemenov, ISOR3X, itpropro, jackiealex, Jevon617, jvbianchi, kakkokari-gtyih,
kazupon, kkulebaev, ktsn, liangmiQwQ, loeffel-io, logica0419, makarasty, mergehez,
MickaelOth, Mini-ghost, miyaoka, mizchi, MrNickFury, mvanhorn, mymx2, naitokosuke,
namhtpyn, naokihaba, nglmercer, odanado, pi0, piob-io, piyota6, Prains,
Q16solver, rahInoue, riderx, Robbe95, robertmoura, ryoppippi, RyutaroYako, sevenc-nanashi,
stepanroznik, teimurjan, ty-ler, umbrella22, ushironoko, W2514, warflash, waszi,
WataruNishimura, Watermelcn, wattanx, web-dev-sam, wenxig, yamanoku

The [credits](../../credits.md) say more about what many of you did. I have not written about everyone yet.

## Before v1

Next come beta and rc, and then the stable v1.

The first priority is to make JS plugins stable. People have been asking to write rules for their own
projects, and the reviews said so too.

I will keep testing on real projects and get closer to the tools you use now, so that switching is
easy.

I also plan to support every version of Vue before 3. Today 2.7 is the only one I test thoroughly.

Working with Oxc's language plugins and further optimization are also on the list.

## About v2

This is further out, but here is the plan for v2.

v2 moves to a new foundation called davinci, where every tool uses the same intermediate representation.
Parts of this rebuild are already in the repository.

At the same time, Vize will move from Rust to [Lyren](https://github.com/ubugeeei-prod/lyren), a
programming language I am making.

One reason is the build. Building Vize takes a lot of time and disk today, and improving that is the first
job for Lyren. The other is that Lyren has formal verification and a strong type system. If I can prove to
the compiler that some code never reads out of bounds, it can optimize that code further. Lyren is still
pre-alpha, so the move is some way off.

In v2 I also want to build the next generation of a UI library, a meta-framework, a state management
library and a router.

## Where this is going

I make Vize because I want every Vue user to have a good development environment. That has not changed
since the start.

After that, davinci will not be only for Vue. I want it to work for Svelte, Solid, Angular, Ripple and
others too, and become infrastructure for the whole frontend.

## Before you go

If you have time, please try the alpha on a project of yours. If it breaks, tell me in
[an issue](https://github.com/ubugeeei-prod/vize/issues/new/choose). A small reproduction helps.

Thank you for this year, and have a happy New Year. See you in 2027.

ubugeeei
