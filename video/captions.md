# Captions (silent video)

Burned-in lower thirds: ivory text on dark `#16261F` at ~90% opacity, 44 px, maximum two lines, plain active voice. Each caption stays at least 3.5 s with a 0.3 s fade in/out. Timestamps match `video/out/final.mp4`.

## Scene 1 — Title (0:00:00.000–0:00:05.000)
- 0:00:00.300 --> 0:00:05.000 Shaadi Seating Solver. Seat 400 guests, then survive a late RSVP.

## Scene 2 — Problem (0:00:05.000–0:00:17.000)
- 0:00:05.300 --> 0:00:09.000 Winter wedding season.
- 0:00:09.300 --> 0:00:13.000 400 guests. Grandparents need warmth. Wheelchair seats. Keep-apart uncles.
- 0:00:13.300 --> 0:00:17.000 Then four guests RSVP late. Hand-seating moves everyone.

## Scene 3 — Product footage (0:00:17.000–0:01:12.000)
The real app capture is sped up slightly; a `sped up` badge is visible while it plays.

- 0:00:17.300 --> 0:00:21.400 Load a demo: 400 guests, 42 tables.
- 0:00:24.500 --> 0:00:28.500 One click sends the plan to Lambda.
- 0:00:42.000 --> 0:00:46.000 Hard rules hold: capacity, access, keep-apart pairs.
- 0:00:46.300 --> 0:00:50.300 Family colours show who sits together.
- 0:00:50.600 --> 0:00:54.300 A family of 4 needs accessible seats.
- 0:01:04.300 --> 0:01:08.000 From scratch would move 326 guests.
- 0:01:08.300 --> 0:01:12.000 Only 15 guests move. Dotted trails show where.

## Scene 4 — AWS card + SAM terminal (0:01:12.000–0:01:37.000)
- 0:01:12.300 --> 0:01:17.000 API Gateway calls Lambda. Lambda uses DynamoDB.
- 0:01:17.300 --> 0:01:21.000 Runs locally on AWS SAM CLI + Docker. No cloud deployment.
- 0:01:21.300 --> 0:01:25.000 SAM starts a real Python Lambda runtime.
- 0:01:25.300 --> 0:01:30.000 A real Lambda solved the 400-guest plan.
- 0:01:30.300 --> 0:01:36.000 Status confirms: Solved by Lambda (SAM local).

## Scene 5 — Results (0:01:37.000–0:01:47.000)
- 0:01:37.300 --> 0:01:41.500 Lambda solved 400 guests in 3.21 s.
- 0:01:41.800 --> 0:01:46.500 Late RSVP: 15 moved, not 326.

## Scene 6 — End (0:01:47.000–0:01:52.000)
- 0:01:47.300 --> 0:01:52.000 Shaadi Seating Solver. Built for Winter Hacks.
