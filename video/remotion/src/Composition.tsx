import React from 'react';
import {
  AbsoluteFill,
  Composition,
  Img,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {Video} from '@remotion/media';
import {loadFont as loadHind} from '@remotion/google-fonts/Hind';
import {loadFont as loadRozhaOne} from '@remotion/google-fonts/RozhaOne';

const {fontFamily: hind} = loadHind('normal', {weights: ['400', '600', '700'], subsets: ['latin']});
const {fontFamily: rozha} = loadRozhaOne();

const INK = '#16261F';
const IVORY = '#FBF7EC';
const GOLD = '#EDA100';
const RED = '#C8321E';

const FPS = 30;
const DURATION_SEC = 112;
const DURATION = FPS * DURATION_SEC;

type Caption = {start: number; end: number; text: string};

const captions: Caption[] = [
  {start: 0.3, end: 5, text: 'Shaadi Seating Solver. Seat 400 guests, then survive a late RSVP.'},
  {start: 5.3, end: 9, text: 'Winter wedding season.'},
  {start: 9.3, end: 13, text: '400 guests. Grandparents need warmth. Wheelchair seats. Keep-apart uncles.'},
  {start: 13.3, end: 17, text: 'Then four guests RSVP late. Hand-seating moves everyone.'},
  {start: 17.3, end: 21.4, text: 'Load a demo: 400 guests, 42 tables.'},
  {start: 24.5, end: 28.5, text: 'One click sends the plan to Lambda.'},
  {start: 42, end: 46, text: 'Hard rules hold: capacity, access, keep-apart pairs.'},
  {start: 46.3, end: 50.3, text: 'Family colours show who sits together.'},
  {start: 50.6, end: 54.3, text: 'A family of 4 needs accessible seats.'},
  {start: 64.3, end: 68, text: 'From scratch would move 326 guests.'},
  {start: 68.3, end: 72, text: 'Only 15 guests move. Dotted trails show where.'},
  {start: 72.3, end: 77, text: 'API Gateway calls Lambda. Lambda uses DynamoDB.'},
  {start: 77.3, end: 81, text: 'Runs locally on AWS SAM CLI + Docker. No cloud deployment.'},
  {start: 81.3, end: 85, text: 'SAM starts a real Python Lambda runtime.'},
  {start: 85.3, end: 90, text: 'A real Lambda solved the 400-guest plan.'},
  {start: 90.3, end: 96, text: 'Status confirms: Solved by Lambda (SAM local).'},
  {start: 97.3, end: 101.5, text: 'Lambda solved 400 guests in 3.21 s.'},
  {start: 101.8, end: 106.5, text: 'Late RSVP: 15 moved, not 326.'},
  {start: 107.3, end: 112, text: 'Shaadi Seating Solver. Built for Winter Hacks.'},
];

const fade = (frame: number, start: number, end: number) => {
  const a = Math.round(start * FPS);
  const b = Math.round(end * FPS);
  const f = Math.round(0.3 * FPS);
  return interpolate(frame, [a, a + f, b - f, b], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
};

const LowerThird: React.FC<{caption: Caption}> = ({caption}) => {
  const frame = useCurrentFrame();
  const opacity = fade(frame, caption.start, caption.end);
  if (opacity <= 0) return null;
  return (
    <div style={{position: 'absolute', left: 96, right: 96, bottom: 96, opacity}}>
      <div
        style={{
          background: 'rgba(22, 38, 31, 0.9)',
          color: IVORY,
          fontFamily: hind,
          fontSize: 44,
          lineHeight: 1.18,
          fontWeight: 600,
          padding: '20px 30px',
          borderRadius: 8,
          maxWidth: 1728,
        }}
      >
        {caption.text}
      </div>
    </div>
  );
};

const FadeIn: React.FC<{children: React.ReactNode; delay?: number}> = ({children, delay = 0}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [delay, delay + 9], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return <div style={{opacity}}>{children}</div>;
};

const TitleCard: React.FC = () => (
  <AbsoluteFill style={{background: INK, color: IVORY, justifyContent: 'center', alignItems: 'center'}}>
    <div style={{textAlign: 'center'}}>
      <FadeIn>
        <div style={{fontFamily: rozha, fontSize: 112, color: GOLD}}>Shaadi Seating Solver</div>
      </FadeIn>
      <FadeIn delay={12}>
        <div style={{fontFamily: hind, fontSize: 46, marginTop: 28}}>
          Winter weddings: seat 400 guests, then survive the late RSVP
        </div>
      </FadeIn>
    </div>
  </AbsoluteFill>
);

const ProblemCard: React.FC<{lines: string[]}> = ({lines}) => (
  <AbsoluteFill style={{background: IVORY, color: INK, justifyContent: 'center', alignItems: 'center', padding: 120}}>
    <FadeIn>
      <div style={{fontFamily: rozha, fontSize: 88, textAlign: 'center'}}>{lines.join(' ')}</div>
    </FadeIn>
  </AbsoluteFill>
);

const HighlightBox: React.FC<{from: number; to: number; x: number; y: number; w: number; h: number; label: string}> = ({from, to, x, y, w, h, label}) => {
  const frame = useCurrentFrame();
  if (frame < Math.round(from * FPS) || frame >= Math.round(to * FPS)) return null;
  const s = 1 + 0.012 * Math.sin(frame / 5);
  return (
    <div style={{position: 'absolute', left: x, top: y, width: w, height: h, border: `5px solid ${GOLD}`, borderRadius: 12, boxSizing: 'border-box', transform: `scale(${s})`, transformOrigin: 'center'}}>
      <div style={{position: 'absolute', left: 0, top: -40, fontFamily: hind, fontSize: 28, color: GOLD, background: INK, padding: '3px 10px', borderRadius: 4, whiteSpace: 'nowrap'}}>{label}</div>
    </div>
  );
};

const Footage: React.FC = () => (
  <AbsoluteFill style={{background: INK}}>
    <Video
      src={staticFile('demo.webm')}
      playbackRate={58.541 / 55}
      objectFit="cover"
      style={{width: '100%', height: '100%'}}
    />
    <HighlightBox from={26} to={55} x={270} y={188} w={900} h={42} label="Status bar" />
    <HighlightBox from={29.3} to={33.3} x={705} y={321} w={72} h={90} label="Family colours" />
    <div style={{position: 'absolute', left: 24, top: 24, background: 'rgba(22,38,31,0.9)', color: IVORY, fontFamily: hind, fontSize: 24, padding: '6px 12px', borderRadius: 4}}>
      Real app capture · sped up
    </div>
  </AbsoluteFill>
);

const AwsCard: React.FC<{terminal: boolean}> = ({terminal}) => (
  <AbsoluteFill style={{background: INK, color: IVORY, padding: 100}}>
    <FadeIn>
      <div style={{fontFamily: rozha, fontSize: 76, color: GOLD, textAlign: 'center'}}>Where AWS fits</div>
      <div style={{display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 44, marginTop: 76}}>
        {[
          {name: 'Browser', detail: 'React app'},
          {name: 'SeatingApi', detail: 'HTTP API'},
          {name: 'SeatingFunction', detail: 'Lambda'},
          {name: 'SeatingTable', detail: 'DynamoDB'},
        ].map((item) => (
          <div key={item.name} style={{border: `4px solid ${item.detail === 'Lambda' ? GOLD : IVORY}`, borderRadius: 12, padding: '22px 20px', fontFamily: hind, fontSize: 32, textAlign: 'center', lineHeight: 1.25}}>
            {item.name}
            <div style={{fontSize: 24, color: '#D8E8DC'}}>{item.detail}</div>
          </div>
        ))}
      </div>
      <div style={{textAlign: 'center', fontFamily: hind, fontSize: 38, marginTop: 56}}>
        Runs locally on AWS SAM CLI + Docker
      </div>
      {terminal && (
        <Img
          src={staticFile('sam-terminal.png')}
          style={{margin: '40px auto 0', maxWidth: 1500, width: 1500, border: `2px solid ${GOLD}`, borderRadius: 8}}
        />
      )}
    </FadeIn>
  </AbsoluteFill>
);

const ResultsCard: React.FC = () => (
  <AbsoluteFill style={{background: IVORY, color: INK, justifyContent: 'center', alignItems: 'center'}}>
    <FadeIn>
      <div style={{fontFamily: rozha, fontSize: 82, color: INK, marginBottom: 42}}>Measured today</div>
      <div style={{display: 'flex', gap: 60}}>
        <div style={{textAlign: 'center'}}><div style={{fontFamily: rozha, fontSize: 110, color: GOLD}}>3.21 s</div><div style={{fontFamily: hind, fontSize: 34}}>Lambda solve · 400 guests</div></div>
        <div style={{textAlign: 'center'}}><div style={{fontFamily: rozha, fontSize: 110, color: RED}}>15 vs 326</div><div style={{fontFamily: hind, fontSize: 34}}>guests moved vs from scratch</div></div>
      </div>
    </FadeIn>
  </AbsoluteFill>
);

const EndCard: React.FC = () => (
  <AbsoluteFill style={{background: INK, color: IVORY, justifyContent: 'center', alignItems: 'center'}}>
    <FadeIn>
      <div style={{fontFamily: rozha, fontSize: 100, color: GOLD}}>Shaadi Seating Solver</div>
      <div style={{fontFamily: hind, fontSize: 42, marginTop: 24}}>Built for Winter Hacks</div>
      <div style={{fontFamily: hind, fontSize: 30, marginTop: 18, color: '#D8E8DC'}}>https://github.com/kshitijpachpande12-max/Shadi-Solver</div>
    </FadeIn>
  </AbsoluteFill>
);

const Main: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{background: INK}}>
      <Sequence name="Title" durationInFrames={5 * FPS}><TitleCard /></Sequence>
      <Sequence name="Problem 1" from={5 * FPS} durationInFrames={4 * FPS}><ProblemCard lines={['Winter wedding season.']} /></Sequence>
      <Sequence name="Problem 2" from={9 * FPS} durationInFrames={4 * FPS}><ProblemCard lines={['400 guests. Grandparents away from the draught. Wheelchair seats. Two uncles who must never share a table.']} /></Sequence>
      <Sequence name="Problem 3" from={13 * FPS} durationInFrames={4 * FPS}><ProblemCard lines={['Then a family RSVPs late. Re-doing the plan by hand moves everyone.']} /></Sequence>
      <Sequence name="Product footage" from={17 * FPS} durationInFrames={55 * FPS}>
        <Footage />
      </Sequence>
      <Sequence name="AWS card" from={72 * FPS} durationInFrames={25 * FPS}>
        <AwsCard terminal={frame >= 85 * FPS} />
      </Sequence>
      <Sequence name="Results" from={97 * FPS} durationInFrames={10 * FPS}><ResultsCard /></Sequence>
      <Sequence name="End" from={107 * FPS} durationInFrames={5 * FPS}><EndCard /></Sequence>
      {captions.map((c) => <LowerThird key={`${c.start}-${c.end}`} caption={c} />)}
    </AbsoluteFill>
  );
};

export const ShaadiDemo: React.FC = () => {
  const {fps} = useVideoConfig();
  void fps;
  return <Main />;
};

export const ShaadiDemoComposition = () => (
  <Composition
    id="ShaadiDemo"
    component={ShaadiDemo}
    durationInFrames={DURATION}
    fps={FPS}
    width={1920}
    height={1080}
  />
);
