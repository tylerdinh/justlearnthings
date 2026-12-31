# Visual patterns that help or hurt learning, December 2026

Read on 2026-12-30. Which visual and interface patterns measurably help adults learn, and which hurt, for a calm,
minimal desktop app with a lot of maths? This is published evidence only. The app's current screens were not assessed.

**How to read the numbers.** *g* and *d* are the gap between two groups in standard deviations: about 0.2 is small, 0.5
medium, 0.8 large. *k* is the number of comparisons. Lines marked **For the app** are my inference, not evidence.
Most figures come from abstracts; the [source list](#sources) says which papers were read further.

## What to take from this

Ordered by strength of evidence, then usefulness here.

1. **Make learners answer before showing the answer, then explain it.** Testing beats rereading (g = 0.50; 0.73 with
   feedback). Explanations (0.49) beat showing the right answer (0.32), which beats a bare right/wrong mark (0.05).
2. **Put words next to the thing they describe.** Labels on the diagram, not in a legend: g = 0.63.
3. **Cut interesting but irrelevant extras.** Removing them: g = 0.33. This is the best learning argument for minimalism.
4. **Break content into meaningful steps.** g = 0.34. Steps set by the designer (0.41) beat leaving it to learners (0.20).
5. **Emphasise little, and precisely.** Cues help (g = 0.43), but underlining too much erased the benefit in one
   experiment, and the pooled effect in maths was about zero.
6. **Fade help as people improve.** Support helps beginners (d = 0.51) and holds back experts (d = -0.43).
7. **Animate only to show change, in short sections, with a pause.** g = 0.23 over still pictures. Decorative animation
   did nothing (-0.05).
8. **Use maps for structure, but keep them small and hierarchical.** Studying a map: g = 0.43. Path tracing gets hard past
   50 nodes in dense graphs and 100 in sparse ones.
9. **Offer a light theme.** Dark text on light is read more accurately. I found no evidence that it improves learning from
   long texts.
10. **Don't expect polish to teach.** Looks change first impressions within milliseconds, and task performance a little.

Not supported: hard-to-read fonts as an aid, serif against sans as a learning choice, a constant progress bar as a
motivator, "more signals are better", and immediate feedback as always best.

## 1. Multimedia learning

The best single source is Noetel et al. (2022), an overview of 29 reviews covering 1,189 studies. Two of its general
results matter here (its figures are from the authors' accepted copy):

- Good design mattered less when learners set the pace (g = 0.27) than when the system did (g = 0.41). Most of this app
  is self-paced, so **expect effects nearer the lower figure**.
- It mattered more for complex material (g = 0.70) than for simple material (g = 0.20).

| Pattern | Effect on learning | Source | Confidence |
|---|---|---|---|
| Related words and pictures close together | g = 0.63, k = 58, n = 2,426 | [Schroeder & Cenkci 2018](https://doi.org/10.1007/s10648-018-9435-9) | Strong |
| Related words and pictures at the same time | g = 0.78, k = 13 | Ginns 2006, in [Noetel 2022](https://doi.org/10.3102/00346543211052329) | Moderate |
| Cues that point at what matters | g = 0.43, k = 209 | Schneider 2018, in Noetel 2022 | Strong overall, weak for maths |
| Content in segments | g = 0.34, k = 123 | [Rey 2019](https://doi.org/10.1007/s10648-018-9456-4), in Noetel 2022 | Strong |
| No irrelevant extras | g = 0.33, k = 68 | [Sundararajan & Adesope 2020](https://doi.org/10.1007/s10648-020-09522-4), in Noetel 2022 | Strong |
| Speech instead of text beside a picture | d = 0.38, or 0.20 corrected for publication bias | [Reinwein 2012](https://doi.org/10.1007/s10936-011-9180-4) | Contested |
| Text added to speech | g = 0.29, k = 34 | [Adesope & Nesbit 2012](https://doi.org/10.1037/a0026147), in Noetel 2022 | Moderate |
| Speech added to text | g = -0.04, k = 23 | Same | Moderate (no benefit) |

**Coherence.** The harm was larger when the extras stayed on screen (0.43) than when they passed by (0.12, not reliable).
Most studies used sessions of 6 to 12 minutes, and emotional benefits weren't measured
([WSU summary](https://news.wsu.edu/press-release/2020/03/19/seductive-details-inhibit-learning)).
**For the app:** remove standing decoration, trivia and unrelated panels from the reading view first.

**Segmenting.** Segmented lessons took much longer (g = 0.92 for time). Learners with *more* prior knowledge gained more on
retention, against the usual assumption. **For the app:** this supports one step per page. Break at ideas, not at a length.

**Redundancy.** Showing key terms from the narration did better than showing it word for word. The gain from adding
text was found for beginners, system-paced material and material without pictures. **For the app:** in videos and
walkthroughs, prefer short on-screen terms and equations to full transcripts over the picture. Keep captions as an option,
because accessibility needs them.

**Modality.** Long narration can reverse the benefit: with a contour map, short audio beat text and long audio lost to it
([Leahy & Sweller 2016](https://doi.org/10.1007/s11251-015-9362-9)). **For the app:** keep spoken stretches short and leave
the equation on screen.

**Expertise reversal.** Across 60 experiments (5,924 people), beginners learned more with high support (d = 0.505) and
advanced learners more with low support (d = -0.428)
([Tetzlaff et al. 2025](https://doi.org/10.1016/j.learninstruc.2025.102142)). Confidence: strong, less clear in humanities
and languages. Noetel found no such pattern across design principles, so it is better shown for *instructional help* than for
layout. **For the app:** hints, labels and worked steps should be collapsible, or shrink as the learner succeeds.

## 2. Reading on screen

This evidence is weaker than typography advice suggests. Most of it measures speed or proofreading, not learning.

- **Line length: moderate lines are a safe choice.** 55 characters gave better comprehension than 100, with 25 in between
  (Dyson & Haselgrove 2001, reported by its first author in
  [Dyson 2004](https://doi.org/10.1080/01449290410001715714)). An
  [earlier study](https://journals.uc.edu/index.php/vl/article/view/5671) found 100 characters read faster than 25 with
  comprehension unchanged, and 55 rated easiest. Confidence: moderate to weak; few, old, small studies. WCAG 1.4.8 (AAA) caps
  width at [80 characters](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html).
  **For the app:** aim for about 55 to 75 characters. The upper end is a judgement.
- **Type size: bigger than usual, within reason.** With 104 people reading Wikipedia at 10 to 26 points, larger text was
  easier to read, and comprehension was better at 18 and 26
  ([Rello et al. 2016](https://doi.org/10.1145/2858036.2858204)). Confidence: weak to moderate; one study, one font (Arial).
  **For the app:** treat 18 as a candidate to test, and let readers change it.
- **Line spacing: avoid extremes.** The same study found only marginal effects, with 0.8 and 1.8 looking worse. WCAG 1.4.8 asks
  for [at least 1.5](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html) to be available, for
  accessibility. **For the app:** about 1.5 fits both.
- **Serif or sans: no meaningful difference.** When fonts differed only in serifs, reading speed didn't change
  ([Arditi & Cho 2005](https://doi.org/10.1016/j.visres.2005.06.013)). People do differ: each reader's fastest font was 35% faster
  than their slowest, with comprehension unaffected
  ([Wallace et al. 2022](https://doi.org/10.1145/3502222)). Confidence: moderate.
  **For the app:** choose for clear maths and tone. A font choice helps more than hunting for the best font.
- **Light or dark: light has the edge for legibility.** Dark text on light gave better acuity and proofreading for younger
  and older adults ([Piepenbrock et al. 2013](https://doi.org/10.1080/00140139.2013.790485)). In an online study of 173
  people, short cognitive tasks scored higher in light mode, 4.92 against 4.55
  ([Gazit et al. 2025](https://doi.org/10.1080/00140139.2025.2483451)). Confidence: moderate for legibility, **weak for
  learning**. An older study of four colour schemes found that contrast improved readability but not retention
  ([Hall & Hanna 2004](https://doi.org/10.1080/01449290410001669932)).
  **For the app:** a dark-only app leaves some legibility on the table. Add a light theme rather than dropping dark.
- **Screen or paper: paper has a small edge.** g = -0.21 for screens over 54 studies, larger under time pressure
  ([Delgado et al. 2018](https://doi.org/10.1016/j.edurev.2018.09.003)). Confidence: strong.
  **For the app:** don't put a timer on reading. Taking practice sets on paper is worth keeping.

**Contrast floors.** These are standards, not learning findings: [4.5:1 for text, 3:1 for large
text](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), and [3:1 for controls and meaningful
graphics](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). They limit how faint "calm" can get.

## 3. Emphasis, highlighting and colour

- **Highlighting done for the reader helps.** Over 36 articles, provided highlighting improved memory and comprehension (both
  0.44). Learners' own highlighting improved memory (0.36) but not comprehension (0.20)
  ([Ponce et al. 2022](https://doi.org/10.1007/s10648-021-09654-1)). Confidence: strong.
  **For the app:** marking the key claim in a step is worth more than a highlighter tool.
- **Too much emphasis cancels itself.** Underlining only the target sentences improved recall. Underlining the targets plus half
  of the others did no better than no underlining
  ([Lorch et al. 1995](https://doi.org/10.1006/ceps.1995.1003)). Cues drew attention only to what was cued. Confidence:
  moderate; one experiment for the "too much" result.
- **Mark the phrase, not the sentence.** On screen, red phrases were recalled better than red sentences, though only for
  incidental details ([Dyson & Gregory 2002](https://journals.uc.edu/index.php/vl/article/view/5733)). Confidence: weak.
  **For the app:** one or two marked phrases a step. No study gives a maximum; that is a judgement.
- **Colour works when it links things.** Matching colours in text and diagram improved retention and transfer, because people found
  the matching part faster (52 people, [Ozcelik et al. 2009](https://doi.org/10.1016/j.compedu.2009.03.002)).
  Confidence: moderate. **For the app:** give a variable the same colour in the equation, graph and sentence, and
  use colour for little else.
- **Maths is the exception to watch.** In Schneider's meta-analysis, cues had almost no effect in maths: 0.08 for retention
  and -0.03 for transfer, from 9 comparisons each. Blinking hurt transfer (read in a
  [university summary](https://www.clearinghouse.edu.tum.de/wp-content/uploads/2018/12/CHU_KR-22_-Schneider_2017_Lernmaterial_Hervorhebungen.pdf),
  not the paper). Confidence: weak, but directly relevant.
- **Cues can annoy experts.** In a school study, extra text-to-picture cues helped beginners and hurt advanced pupils
  ([Richter et al. 2018](https://eric.ed.gov/?id=EJ1178409)). Schneider's data show no such harm. Contested.
- **Never colour alone.** WCAG 1.4.1 [requires a second cue](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html).

## 4. Showing structure

- **Concept maps help, and building beats viewing.** g = 0.58 overall over 142 effects (n = 11,814): 0.72 for creating,
  0.43 for studying ([Schroeder et al. 2018](https://doi.org/10.1007/s10648-017-9403-9)). Confidence: strong. Limits: what
  they are compared with varies a lot. **For the app:** let learners predict or place a link sometimes, not only look.
- **Hierarchy suits beginners better than a web.** With 24 adults, beginners gained more conceptual knowledge from a
  hierarchical map, and felt more lost with a network
  ([Amadieu et al. 2009](https://doi.org/10.1016/j.learninstruc.2009.02.005)). Confidence: weak; tiny sample.
- **Large graphs stop being readable.** Finding the shortest path became very hard above 50 nodes in dense graphs and 100 in sparse
  ones ([Yoghourdjian et al. 2020](https://doi.org/10.1109/tvcg.2020.3030459)). Above 20 nodes a matrix beat a node-link
  diagram on most tasks, except following paths
  ([Ghoniem et al. 2004](https://doi.org/10.1109/infvis.2004.1)). Confidence: moderate; these test
  reading a graph, not learning from it. **For the app:** open on one claim and its reasoning chain, laid out in order, not
  on the whole graph. Following paths is what node-link diagrams are good at.
- **Overviews help weaker readers most.** In two experiments (N = 130), hypertext with topic overviews and meaningful links
  helped low-skilled readers. High-skilled readers showed no difference. Without signals people navigated less efficiently
  ([Naumann et al. 2007](https://doi.org/10.1037/0022-0663.99.4.791)). Confidence: moderate.
- **Advance organizers help, by an amount I couldn't confirm.** A review of 135 studies found gains in learning and
  retention ([Luiten et al. 1980](https://doi.org/10.3102/00028312017002211)). Confidence: moderate to weak; old.
  **For the app:** the lesson plan can do this job. Keep it short and reachable, not permanently in view.

## 5. Retrieval, feedback, confidence and progress

- **Hide the answer until there is an attempt.** Testing beat restudying by g = 0.50. Recall produced more than recognition: 0.61
  for cued recall against 0.29 for recognition, multiple choice included. With feedback 0.73, without 0.39. With no feedback
  and success at or below 50%, there was no benefit (0.03)
  ([Rowland 2014](https://doi.org/10.1037/a0037559)). Confidence: strong.
  **For the app:** never show an answer beside its question. Prefer typed or recalled answers where grading allows.
- **Predictions help for what they ask about.** Questions before teaching: g = 0.54 on the same material, 0.04 on the rest
  ([St. Hilaire et al. 2024](https://doi.org/10.3758/s13423-023-02353-8)). Confidence: strong.
  **For the app:** aim each prediction at the step's main idea, not at a side detail.
- **Explain, don't just mark.** In computer-based lessons: explanation 0.49, correct answer 0.32, right/wrong only 0.05, with larger
  effects in maths ([Van der Kleij et al. 2015](https://doi.org/10.3102/0034654314564881)). A wider review (435
  studies) agrees: high-information feedback 0.99, simple reward or punishment 0.24
  ([Wisniewski et al. 2020](https://doi.org/10.3389/fpsyg.2019.03087)). Confidence: strong.
  **For the app:** give the explanation the most space, and the tick or cross the least.
- **Feedback timing: contested.** Van der Kleij found delay worse. A lab study found delay better
  ([Butler et al. 2007](https://doi.org/10.1037/1076-898X.13.4.273)). The largest classroom test, 38 classes, found no
  difference: 0.002, interval -0.05 to 0.05
  ([Fyfe et al. 2021](https://doi.org/10.1177/25152459211027575)). **For the app:** choose timing by feel and flow.
- **Confident mistakes are the most fixable.** Errors made with high confidence were the likeliest to be corrected after feedback
  ([Butterfield & Metcalfe 2001](https://doi.org/10.1037/0278-7393.27.6.1491)). Confidence: moderate.
  **For the app:** put "you were sure, and it was wrong" where the learner will see it, without scolding.
- **Asking for confidence isn't neutral.** Ratings raised reasoning scores for people sure of their ability and lowered
  them for people who weren't ([Double & Birney 2017](https://doi.org/10.1080/13546783.2017.1289121)). A later study traced it to the
  word "confident", and rewording removed it
  ([Double & Birney 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6557865/)). In 2025, only people with poor self-monitoring
  gained ([Choo & Double](https://doi.org/10.1080/13546783.2025.2542252)). For memory tasks the average effect is nil,
  g = 0.054 ([Double et al. 2018](https://doi.org/10.1080/09658211.2017.1404111)). Contested; these are tests, not
  lessons. **For the app:** keep the slider small, and try wording such as "How likely is this to be right?".
- **Worked examples help in maths.** g = 0.48 over 55 studies. Correct examples did better than incorrect ones. Adding
  self-explanation prompts *reduced* the benefit
  ([Barbieri et al. 2023](https://doi.org/10.1007/s10648-023-09745-1)). Confidence: strong for examples.
- **Fade the steps, last one first.** Removing steps gradually beat example-then-problem pairs on similar problems
  ([Renkl et al. 2002](https://doi.org/10.1080/00220970209599510)). Adding prompts to name the principle extended this to
  new kinds of problem ([Atkinson et al. 2003](https://doi.org/10.1037/0022-0663.95.4.774)). Confidence: moderate.
- **Self-explanation prompts: good on average, contested in maths.** g = 0.55 over 69 effects
  ([Bisra et al. 2018](https://doi.org/10.1007/s10648-018-9434-x)), against Barbieri's result above.
  **For the app:** keep the "thinking" field optional, and don't attach it to every worked step.
- **Seeing progress towards a goal helps people reach it.** d = 0.40 over 138 randomised studies
  ([Harkin et al. 2016](https://doi.org/10.1037/bul0000025)). Confidence: strong for goals in general, not specific to learning.
- **Progress bars alone do little.** In 32 web-survey experiments a constant bar didn't reduce drop-out, and a bar that starts slowly
  increased it ([Villar et al. 2013](https://doi.org/10.1177/0894439313497468)). Surveys, not lessons.
  **For the app:** a quiet "step 3 of 8" is enough. Avoid a bar that crawls early.
- **Gamification: small gains, real risks.** Learning g = 0.49 (19 studies), motivation 0.36, behaviour 0.25, the last two less stable
  ([Sailer & Homner 2020](https://doi.org/10.1007/s10648-019-09498-w)). But rewards for taking part cut later free-choice
  interest (d = -0.40), while positive feedback raised it (0.33)
  ([Deci et al. 1999](https://doi.org/10.1037/0033-2909.125.6.627)). Contested.
- **Streaks cut both ways.** In seven studies, showing an intact streak raised continued use compared with showing a broken one. Letting
  people repair it softened the drop ([Silverman & Barasch 2023](https://doi.org/10.1093/jcr/ucac029)). It measured engagement, not
  learning. **For the app:** nothing here says a calm app needs points or streaks. Show what was learned instead.

## 6. Animation and motion

- **Animation beats still pictures a little.** g = 0.226 over 61 studies (n = 7,036)
  ([Berney & Bétrancourt 2016](https://doi.org/10.1016/j.compedu.2016.06.005)), and more with spoken commentary (0.336).
  An earlier review found d = 0.40 when the
  motion carries the content ([Höffler & Leutner 2007](https://doi.org/10.1016/j.learninstruc.2007.09.013)) and about
  zero when it decorates (-0.05, from Noetel 2022). Confidence: strong for the small average.
- **Still pictures can win.** In four experiments, printed diagrams with text beat narrated animation on 4 of 8 measures and tied on
  the rest ([Mayer et al. 2005](https://eric.ed.gov/?id=EJ734261)).
- **What disappears must be remembered.** Animation did better in short sections and lost its advantage in long ones
  ([Wong et al. 2012](https://doi.org/10.1016/j.learninstruc.2012.05.004)). Confidence: moderate.
  **For the app:** leave earlier lines of a derivation visible, and end each chapter on a complete still frame.
- **Give a pause button.** Learner-paced versions gave better results on hard questions, even though the buttons were rarely used
  ([Hasler et al. 2007](https://doi.org/10.1002/acp.1345), primary pupils). Another study found better transfer but
  much more time spent ([Tabbers & de Koeijer 2010](https://doi.org/10.1007/s11251-009-9119-4)). Confidence: moderate. **For the app:**
  predict pauses do the segmenting for the learner, which is the stronger form (section 1).
- **Motion can make people ill.** WCAG asks that non-essential motion from interaction
  [can be turned off](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) (AAA), and that anything moving
  by itself for over 5 seconds beside other content [can be
  paused](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) (A).
  **For the app:** with reduced motion on, replace slides and zooms with a cut or fade, and keep walkthroughs playable by step.

## 7. Looks and minimalism

**Effects on liking**

- People judge a page's looks within 17 to 50 ms. Simple pages that look like what people expect are liked most
  ([Tuch et al. 2012](https://doi.org/10.1016/j.ijhcs.2012.06.003)). Confidence: strong for first impressions.

**Effects on performance and learning**

- **Performance: small and contested.** g = 0.12 over 25 studies
  ([Thielsch et al. 2019](https://doi.org/10.1145/3340764.3340794)), then g = 0.29 over 31 studies in the group's 2026 update, with high
  unexplained variation and prior experience as a possible confound
  ([record](https://zenodo.org/records/18777943)). A direct test with 331 people found no effect on accuracy or speed
  ([Thielsch, Haines & Flacke 2019](https://doi.org/10.7717/peerj.6516)). These are tasks such as searching, not learning.
- **"Emotional design": moderate for learning, oddly small for liking.** Pleasant colours and faces on graphics improved retention
  (0.35) and transfer (0.27), but liking only by 0.10
  ([Wong & Adesope 2021](https://doi.org/10.1007/s10648-020-09545-x), agreeing with
  [Brom et al. 2018](https://doi.org/10.1016/j.edurev.2018.09.004)). Confidence: moderate. Colour and faces were pooled, so
  colour's own share is unknown. **For the app:** warmth in the teaching graphics is defensible. This isn't a case for
  mascots or decoration, which run into section 1's coherence result.
- **Busy surroundings: shown in children only.** Kindergartners in a decorated room were more distracted and learned less
  ([Fisher et al. 2014](https://doi.org/10.1177/0956797614533801)). Don't quote this for adults.

**For the app:** minimalism is supported as *removing what competes with the idea*. It isn't supported as removing labels, structure,
contrast or feedback, all of which help. No study found tests a minimal learning app against a busy one.

## 8. Hard-to-read fonts

- **They don't help.** Over 25 articles (3,135 people): recall d = -0.01, transfer 0.03. They took longer (0.52) and made people feel
  they had learned less (-0.43) ([Xie et al. 2018](https://doi.org/10.1007/s10648-018-9442-x)). Confidence: strong.
- The famous maths-puzzle result disappeared when pooled with 16 replications
  ([Meyer et al. 2015](https://doi.org/10.1037/xge0000049)).
- Sans Forgetica, a font sold as a memory aid, gave equal or worse memory in four experiments
  ([Taylor et al. 2020](https://doi.org/10.1080/09658211.2020.1758726)).
- The [original 2010 claim](https://escholarship.org/content/qt4wd1s7hj/qt4wd1s7hj.pdf) is still widely quoted. Don't build on it.

**For the app:** make the text easy and the thinking hard.

## Sources

**Read beyond the abstract** (relevant sections):
[Noetel et al. 2022](https://doi.org/10.3102/00346543211052329), *Review of Educational Research* (author's
[accepted copy](https://osf.io/preprints/psyarxiv/pynzr));
[Rowland 2014](https://doi.org/10.1037/a0037559), *Psychological Bulletin*;
[Wisniewski, Zierer & Hattie 2020](https://doi.org/10.3389/fpsyg.2019.03087), *Frontiers in Psychology*;
[Dyson 2004](https://doi.org/10.1080/01449290410001715714), *Behaviour & Information Technology*;
[Gazit et al. 2025](https://doi.org/10.1080/00140139.2025.2483451), *Ergonomics*;
the W3C's WCAG 2.2 pages linked above.

**Abstract only:**

| Topic | Papers |
|---|---|
| Multimedia | Schroeder & Cenkci 2018, Rey et al. 2019, Sundararajan & Adesope 2020, Bisra et al. 2018, Barbieri et al. 2023, Ponce et al. 2022, Schroeder et al. 2018, Wong & Adesope 2021, Xie et al. 2018 (all *Educational Psychology Review*); Reinwein 2012 (*J. Psycholinguistic Research*); Adesope & Nesbit 2012 (*J. Educational Psychology*); Tetzlaff et al. 2025 and Wong et al. 2012 (*Learning and Instruction*); Leahy & Sweller 2016 (*Instructional Science*) |
| Reading | Dyson & Kipping 1998 and Dyson & Gregory 2002 (*Visible Language*); Rello et al. 2016 (*CHI*); Arditi & Cho 2005 (*Vision Research*); Wallace et al. 2022 (*ACM TOCHI*); Piepenbrock et al. 2013 (*Ergonomics*); Hall & Hanna 2004 (*Behaviour & Information Technology*); Delgado et al. 2018 (*Educational Research Review*) |
| Emphasis, structure | Lorch et al. 1995 (*Contemporary Educational Psychology*); Ozcelik et al. 2009 (*Computers & Education*); Richter et al. 2018 and Naumann et al. 2007 (*J. Educational Psychology*); Amadieu et al. 2009 (*Learning and Instruction*); Yoghourdjian et al. 2020 (*IEEE TVCG*); Ghoniem et al. 2004 (*IEEE InfoVis*); Luiten et al. 1980 (*American Educational Research Journal*) |
| Retrieval, feedback, motivation | St. Hilaire et al. 2024 and Double & Birney 2019 (*Psychonomic Bulletin & Review*); Van der Kleij et al. 2015 (*Review of Educational Research*); Butler et al. 2007 (*JEP: Applied*); Fyfe et al. 2021 (*AMPPS*); Butterfield & Metcalfe 2001 (*JEP: LMC*); Double & Birney 2017 and Choo & Double 2025 (*Thinking & Reasoning*); Double et al. 2018 (*Memory*); Renkl et al. 2002 (*J. Experimental Education*); Atkinson et al. 2003 (*J. Educational Psychology*); Harkin et al. 2016 and Deci et al. 1999 (*Psychological Bulletin*); Villar et al. 2013 (*Social Science Computer Review*); Sailer & Homner 2020 (*Educational Psychology Review*); Silverman & Barasch 2023 (*J. Consumer Research*) |
| Motion, looks, fonts | Berney & Bétrancourt 2016 (*Computers & Education*); Höffler & Leutner 2007 (*Learning and Instruction*); Mayer et al. 2005 (*JEP: Applied*); Hasler et al. 2007 (*Applied Cognitive Psychology*); Tabbers & de Koeijer 2010 (*Instructional Science*); Tuch et al. 2012 (*IJHCS*); Thielsch et al. 2019 (*Mensch und Computer*); Thielsch, Haines & Flacke 2019 (*PeerJ*); Brom et al. 2018 (*Educational Research Review*); Fisher et al. 2014 (*Psychological Science*); Meyer et al. 2015 (*JEP: General*); Taylor et al. 2020 (*Memory*); Oppenheimer et al. 2010 (*CogSci*) |

## Not verified

- **Second-hand numbers.** Schneider's signalling figures come from Noetel and a German university summary. The effect sizes given for
  Ginns, Rey, Sundararajan & Adesope and the split in Adesope & Nesbit come from Noetel.
- **Lorch 1995.** The publisher's and university's pages blocked reading. The "too much underlining" result is from the university
  page's abstract as shown in search results; a shorter abstract in ERIC agrees on the attention finding.
- **Fyfe 2021.** The figures were read from the abstract on a New York University page, not at the journal.
- **The 2026 looks meta-analysis.** Only its data record was read, not the article.
- **Left out because I couldn't open them:** Adesope et al. 2017 on practice testing (sources disagreed on its numbers), and Hanus &
  Fox 2015, often cited as showing that badges hurt motivation.
- **Looks and trust, or looks and perceived usability.** I found no source I could open with an effect size for either.
- **No good evidence found** on dark mode and long-text comprehension, how much emphasis is too much as a number, dictation or chat
  layouts, colour-coded equations specifically, or minimal against busy learning apps for adults.
- **Mostly short studies.** Many of these experiments last minutes and use students. Effects over months of
  self-directed study could be smaller or different.
