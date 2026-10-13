import type { CSSProperties } from 'react';
import type { RandomRollCallStudent } from '@halfacre/contracts';
import { Orbit, Sparkles, Sprout } from 'lucide-react';
import './stage.css';

type StageStudent = RandomRollCallStudent;
type DrawStageProps = {
  theme: 'default' | 'cosmos' | 'apple';
  drawing: boolean;
  student: StageStudent | null;
  drawKey: string;
  candidates: number;
  roster: StageStudent[];
};
type StageStyle = CSSProperties & Record<`--${string}`, string | number>;

function StudentName({ student }: { student: StageStudent }) {
  return (
    <>
      <strong className="draw-student-name">{student.name}</strong>
      <span className="draw-student-number">
        {student.studentNumber ? `学号 ${student.studentNumber}` : '这一刻，交给你'}
      </span>
    </>
  );
}

function CardEmblem() {
  return (
    <svg viewBox="0 0 100 120" fill="none" aria-hidden="true">
      <path d="m50 9 30 51-30 51L20 60 50 9Z" stroke="currentColor" />
      <path d="m50 25 20 35-20 35-20-35 20-35Z" stroke="currentColor" opacity=".4" />
      <circle cx="50" cy="60" r="15" stroke="currentColor" />
      <path d="M50 43v34M33 60h34M38 48l24 24M38 72l24-24" stroke="currentColor" />
      <circle cx="50" cy="60" r="5" fill="currentColor" />
      <circle cx="50" cy="10" r="3" fill="currentColor" />
      <circle cx="50" cy="110" r="3" fill="currentColor" />
    </svg>
  );
}

function DefaultScene({
  drawing,
  student,
  roster,
}: Omit<DrawStageProps, 'theme' | 'drawKey' | 'candidates'>) {
  const preview = roster.slice(0, 8);
  return (
    <div className="draw-default-scene">
      <div className="draw-default-orbit draw-default-orbit-outer" />
      <div className="draw-default-orbit draw-default-orbit-inner" />
      <span className="draw-default-spark draw-default-spark-one">✦</span>
      <span className="draw-default-spark draw-default-spark-two">✧</span>
      <div className="draw-default-content">
        <span className="draw-default-symbol">
          <Sparkles size={28} strokeWidth={1.4} />
        </span>
        <p className="draw-scene-eyebrow">
          {drawing
            ? '小小的期待，即将揭晓'
            : student
              ? '这一次，就是你'
              : '每一个声音，都值得被听见'}
        </p>
        {drawing ? (
          <div className="draw-name-window">
            <div className="draw-name-reel">
              {[...preview, ...preview].map((item, index) => (
                <span key={`${item.id}-${index}`}>{item.name}</span>
              ))}
              {preview.length === 0 && <span>准备揭晓</span>}
            </div>
          </div>
        ) : student ? (
          <div className="draw-result" key={student.id}>
            <StudentName student={student} />
          </div>
        ) : (
          <div className="draw-default-welcome">
            <strong>下一位，会是谁？</strong>
            <span>准备好了，就让好运选一位同学</span>
          </div>
        )}
      </div>
      <div className="draw-default-bottom">
        <i />
        <span>让课堂，多一点期待</span>
        <i />
      </div>
    </div>
  );
}

function CosmosScene({ drawing, student }: { drawing: boolean; student: StageStudent | null }) {
  return (
    <div className="draw-cosmos-scene">
      <div className="draw-cosmos-nebula" />
      <div className="draw-cosmos-stars">
        {Array.from({ length: 42 }, (_, index) => (
          <i
            key={index}
            style={
              {
                '--star-x': `${(index * 37 + 11) % 100}%`,
                '--star-y': `${(index * 23 + 7) % 100}%`,
                '--star-delay': `${(index % 7) * -0.6}s`,
                '--star-size': `${index % 4 === 0 ? 3 : 2}px`,
              } as StageStyle
            }
          />
        ))}
      </div>
      <div className="draw-cosmos-horizon" />
      <div className="draw-cosmos-orbit">
        <div className="draw-cosmos-ring">
          {Array.from({ length: 12 }, (_, index) => (
            <div
              className="draw-orbit-card"
              key={index}
              style={{ '--card-angle': `${index * 30}deg` } as StageStyle}
            >
              <CardEmblem />
            </div>
          ))}
        </div>
      </div>
      <div className="draw-cosmos-feature">
        <div className={`draw-cosmos-card${!drawing && student ? ' is-revealed' : ''}`}>
          <div className="draw-cosmos-card-back">
            <span>✦</span>
            <CardEmblem />
            <small>藏在星光里的答案</small>
          </div>
          <div className="draw-cosmos-card-front">
            <span className="draw-cosmos-card-star">✦</span>
            {!drawing && student && <StudentName student={student} />}
            <small>你是今天的一束星光</small>
          </div>
        </div>
      </div>
      <p className="draw-cosmos-caption">
        {drawing
          ? '星轨流转，答案正向你靠近'
          : student
            ? '群星之间，刚好选中你'
            : '十二张星牌，等待一次奇妙相遇'}
      </p>
    </div>
  );
}

function Apple() {
  return (
    <svg viewBox="0 0 80 88" fill="none" aria-hidden="true">
      <path d="M40 24c-4-9 0-16 7-19" stroke="#76513b" strokeWidth="5" strokeLinecap="round" />
      <path d="M42 18c2-12 13-17 25-12-4 12-14 17-25 12Z" fill="#579260" />
      <path
        d="M40 26C13 10-4 39 9 64c9 20 22 20 31 16 9 4 22 4 31-16C84 39 67 10 40 26Z"
        fill="#e66558"
      />
      <path d="M40 26c24-13 39 12 29 35-8 18-17 24-29 19 13-8 21-32 0-54Z" fill="#cf4d43" />
      <path d="M21 36c-6 5-7 12-6 18" stroke="#ffc5b1" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

function Classmate({ index }: { index: number }) {
  return (
    <svg viewBox="0 0 72 94" fill="none" aria-hidden="true">
      <path d="M12 94V78c0-14 10-24 24-24s24 10 24 24v16" fill="currentColor" />
      <path d="m27 61 9 11 9-11" fill="#fffdf6" />
      <rect x="29" y="48" width="14" height="17" rx="7" fill="#e5b793" />
      <ellipse cx="36" cy="31" rx="23" ry="26" fill="#f3cfad" />
      <path
        d={
          index % 2 === 0
            ? 'M13 33C4 4 29-5 43 4c19-1 23 14 16 32-4-11-7-18-12-20-4 8-17 7-23 2-3 6-6 11-11 15Z'
            : 'M12 35C1 10 20-4 36 2c23-5 34 13 24 34l-5-16c-12 6-23 6-37 0l-6 15Z'
        }
        fill={index % 3 === 0 ? '#684938' : '#37343b'}
      />
      <circle cx="27" cy="34" r="2" fill="#37343b" />
      <circle cx="45" cy="34" r="2" fill="#37343b" />
      <path d="M31 44q5 5 10 0" stroke="#a36556" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="21" cy="41" rx="4" ry="2" fill="#e69c8b" opacity=".6" />
      <ellipse cx="51" cy="41" rx="4" ry="2" fill="#e69c8b" opacity=".6" />
    </svg>
  );
}

function AppleScene({
  drawing,
  student,
  roster,
}: Omit<DrawStageProps, 'theme' | 'drawKey' | 'candidates'>) {
  const seats = Math.min(Math.max(roster.length, 1), 9);
  const selected = student
    ? Math.max(
        roster.findIndex((item) => item.id === student.id),
        0,
      ) % seats
    : Math.floor(seats / 2);
  const seatPosition = (index: number) => (seats === 1 ? 50 : 12 + (index / (seats - 1)) * 76);
  return (
    <div
      className="draw-apple-scene"
      style={{ '--apple-target': `${seatPosition(selected)}%` } as StageStyle}
    >
      <div className="draw-apple-sun" />
      <div className="draw-apple-cloud draw-apple-cloud-one" />
      <div className="draw-apple-cloud draw-apple-cloud-two" />
      <div className="draw-apple-hill draw-apple-hill-back" />
      <div className="draw-apple-hill draw-apple-hill-front" />
      <div className="draw-apple-tree">
        <span />
        <i />
        <i />
        <i />
      </div>
      <div className="draw-apple-heading">
        <p className="draw-scene-eyebrow">
          {drawing
            ? '苹果出发啦，猜猜会落在哪里'
            : student
              ? '叮！一份好运落在你头上'
              : '一颗苹果，一次小小的惊喜'}
        </p>
        {!drawing && student ? (
          <div className="draw-result">
            <StudentName student={student} />
          </div>
        ) : (
          <strong>{drawing ? '下一个是谁…' : '下一个是谁？'}</strong>
        )}
      </div>
      <div className="draw-apple-crowd">
        {Array.from({ length: seats }, (_, index) => (
          <div
            key={index}
            className={`draw-classmate${student && index === selected ? ' is-selected' : ''}`}
            style={
              {
                '--seat-x': `${seatPosition(index)}%`,
                '--shirt': ['#7098c7', '#8db8a2', '#c7a170', '#a58abb', '#d78f86'][index % 5],
                '--seat-delay': `${index * -0.4}s`,
              } as StageStyle
            }
          >
            <div className="draw-classmate-hit">✦</div>
            <Classmate index={index} />
            <div className="draw-classmate-shadow" />
          </div>
        ))}
      </div>
      <div className="draw-flying-apple">
        <Apple />
      </div>
      <p className="draw-apple-caption">
        {drawing
          ? '请接住这份课堂小幸运'
          : student
            ? '到你啦，让我们听听你的想法'
            : '同学们已经准备好，等你抛出第一颗苹果'}
      </p>
    </div>
  );
}

/** Presentation only: the page owns selection, timing, persistence and fullscreen. */
export function DrawStage({
  theme,
  drawing,
  student,
  drawKey,
  candidates,
  roster,
}: DrawStageProps) {
  const Icon = theme === 'cosmos' ? Orbit : theme === 'apple' ? Sprout : Sparkles;
  const label = theme === 'cosmos' ? '星空抽卡' : theme === 'apple' ? '下一个是谁' : '默认主题';
  return (
    <section
      className={`draw-stage draw-stage-${theme}${drawing ? ' is-drawing' : ''}${student && !drawing ? ' has-result' : ''}`}
      aria-label={`${label}舞台`}
      aria-busy={drawing}
    >
      <div className="draw-stage-label" aria-hidden="true">
        <Icon size={14} />
        <span>{label}</span>
      </div>
      <div className="draw-stage-count" aria-hidden="true">
        {candidates} 位同学待抽取
      </div>
      <div className="draw-stage-scene" key={`${theme}-${drawKey}`} aria-hidden="true">
        {theme === 'cosmos' ? (
          <CosmosScene drawing={drawing} student={student} />
        ) : theme === 'apple' ? (
          <AppleScene drawing={drawing} student={student} roster={roster} />
        ) : (
          <DefaultScene drawing={drawing} student={student} roster={roster} />
        )}
      </div>
      <p className="draw-stage-announcement" role="status" aria-live="polite" aria-atomic="true">
        {!drawing && student
          ? `本次点到：${student.name}${student.studentNumber ? `，学号 ${student.studentNumber}` : ''}`
          : ''}
      </p>
    </section>
  );
}
