import React, { useEffect, useRef, useState } from 'react';
import {
  Check, Dumbbell, Heart, Music, Pause, Play, Plus, RotateCcw,
  ShieldCheck, SkipForward, Trash2, Trophy, Volume2, VolumeX,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { fmtDate, fmtTime } from '../../utils';
import { PanelHeader } from '../Shared';
import muscleFrontImg from '../../assets/muscle-man-front.jpg';
import muscleBackImg from '../../assets/muscle-man-back.jpg';

const MUSCLE_GROUPS = {
  front: [
    { id: 'shoulders', name: 'Shoulders', spot: [85, 134], exercises: ['Overhead Dumbbell Press', 'Lateral Raises', 'Front Raises'], reps: '3 sets × 12 reps', tip: 'Keep your core tight and avoid shrugging.' },
    { id: 'chest', name: 'Chest', spot: [115, 149], exercises: ['Bench Press', 'Incline Dumbbell Press', 'Push-Ups'], reps: '3 sets × 10–12 reps', tip: 'Lower slowly and squeeze at the top.' },
    { id: 'biceps', name: 'Biceps', spot: [72, 173], exercises: ['Dumbbell Curls', 'Hammer Curls', 'EZ-Bar Curls'], reps: '3 sets × 12 reps', tip: 'Keep elbows pinned by your sides.' },
    { id: 'abs', name: 'Abs & Core', spot: [135, 198], exercises: ['Plank Hold', 'Hanging Leg Raises', 'Bicycle Crunches'], reps: '3 sets × 30–45 sec', tip: 'Breathe steadily and brace your stomach.' },
    { id: 'forearms', name: 'Forearms', spot: [55, 222], exercises: ['Wrist Curls', 'Farmer Walk', 'Reverse Curls'], reps: '3 sets × 15 reps', tip: 'Control the wrist movement slowly.' },
    { id: 'quads', name: 'Quads', spot: [108, 306], exercises: ['Barbell Squats', 'Leg Press', 'Walking Lunges'], reps: '4 sets × 10–12 reps', tip: 'Push through mid-foot and keep knees aligned.' },
    { id: 'calves', name: 'Calves', spot: [102, 390], exercises: ['Standing Calf Raises', 'Seated Calf Raises', 'Jump Rope'], reps: '3 sets × 15–20 reps', tip: 'Pause 1 second at the top of each rep.' },
  ],
  back: [
    { id: 'traps', name: 'Upper Back & Traps', spot: [135, 125], exercises: ['Barbell Shrugs', 'Face Pulls', 'Seated Rows'], reps: '3 sets × 12 reps', tip: 'Pull shoulder blades back and down.' },
    { id: 'lats', name: 'Lats', spot: [110, 170], exercises: ['Lat Pulldowns', 'Pull-Ups', 'Single-Arm Dumbbell Row'], reps: '3 sets × 10–12 reps', tip: 'Pull with your elbows rather than your hands.' },
    { id: 'triceps', name: 'Triceps', spot: [74, 170], exercises: ['Rope Pushdowns', 'Overhead Extension', 'Bench Dips'], reps: '3 sets × 12 reps', tip: 'Lock out cleanly without flaring elbows.' },
    { id: 'glutes', name: 'Glutes', spot: [113, 252], exercises: ['Hip Thrusts', 'Bulgarian Split Squats', 'Glute Bridges'], reps: '3 sets × 12 reps', tip: 'Pause and squeeze at the top.' },
    { id: 'hamstrings', name: 'Hamstrings', spot: [106, 312], exercises: ['Romanian Deadlifts', 'Seated Leg Curls', 'Good Mornings'], reps: '3 sets × 10–12 reps', tip: 'Hinge at the hips with a flat back.' },
    { id: 'calves', name: 'Calves', spot: [101, 386], exercises: ['Standing Calf Raises', 'Seated Calf Raises', 'Jump Rope'], reps: '3 sets × 15–20 reps', tip: 'Pause 1 second at the top of each rep.' },
  ],
};

const ALL_MUSCLES = [...MUSCLE_GROUPS.front, ...MUSCLE_GROUPS.back];

export function MuscleMapExplorerFeature({ token, onNotify }) {
  const [side, setSide] = useState('front');
  const [selectedId, setSelectedId] = useState('chest');
  const [focuses, setFocuses] = useState([]);
  const [workouts, setWorkouts] = useState([]);
  const [targetLevel, setTargetLevel] = useState('Priority');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiRequest('/premium/muscles', token);
    setFocuses(res.focuses || []);
    setWorkouts(res.workouts || []);
  };

  useEffect(() => { load(); }, []);

  const activeMuscle = ALL_MUSCLES.find((m) => m.id === selectedId) || ALL_MUSCLES[0];
  const savedFocus = focuses.find((f) => f.muscleId === activeMuscle.id);

  useEffect(() => {
    setTargetLevel(savedFocus?.targetLevel || 'Priority');
    setNote(savedFocus?.note || '');
  }, [selectedId, focuses]);

  const saveFocus = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(`/premium/muscles/${activeMuscle.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ muscleName: activeMuscle.name, targetLevel, note }),
      });
      onNotify?.(`Saved focus for ${activeMuscle.name}`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const removeFocus = async () => {
    setBusy(true);
    try {
      await apiRequest(`/premium/muscles/${activeMuscle.id}`, token, { method: 'DELETE' });
      onNotify?.('Focus removed');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const fillColor = (id) => {
    if (id === selectedId) return 'rgba(var(--accent-rgb), 0.56)';
    if (focuses.some((f) => f.muscleId === id)) return 'rgba(var(--accent-rgb), 0.28)';
    return 'rgba(255, 255, 255, 0.04)';
  };

  const activeSideMuscles = MUSCLE_GROUPS[side] || MUSCLE_GROUPS.front;
  const activeSpot = activeSideMuscles.find((m) => m.id === selectedId)?.spot;

  const relatedWorkouts = workouts.filter((w) =>
    `${w.title} ${w.details}`.toLowerCase().includes(activeMuscle.name.split(' ')[0].toLowerCase())
  );

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Muscle Map Explorer</h3>
          <p>Tap any muscle on the athlete to inspect exercises and save focus</p>
        </div>
        <div className="row-actions">
          <button className={side === 'front' ? 'btn-primary small' : 'btn-outline small'} onClick={() => { setSide('front'); setSelectedId('chest'); }} type="button">
            Front View
          </button>
          <button className={side === 'back' ? 'btn-primary small' : 'btn-outline small'} onClick={() => { setSide('back'); setSelectedId('lats'); }} type="button">
            Back View
          </button>
        </div>
      </div>

      <div className="muscle-explorer-grid">
        <div className="muscle-svg-box">
          <div className="muscle-figure-stage" key={side}>
            <img
              src={side === 'front' ? muscleFrontImg : muscleBackImg}
              alt={side === 'front' ? 'Front view muscular gym athlete' : 'Back view muscular gym athlete'}
              className="muscle-photo"
              draggable={false}
            />
            <div className="muscle-scan-beam" aria-hidden="true" />
            <div className="muscle-stage-hud">
              <span>{side === 'front' ? 'FRONT' : 'BACK'}</span>
              <b>{activeMuscle.name}</b>
            </div>

            <svg viewBox="0 0 270 480" className="muscle-overlay-svg" role="img" aria-label="Interactive real athlete muscle map">
              <defs>
                <filter id="muscleGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {side === 'front' ? (
                <>
                  {/* Shoulders (Deltoid Caps) */}
                  <g
                    onClick={() => setSelectedId('shoulders')}
                    className={`muscle-part ${selectedId === 'shoulders' ? 'active' : ''}`}
                    filter={selectedId === 'shoulders' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M98 118 C82 120 73 132 74 148 C81 153 91 148 97 137 Z" fill={fillColor('shoulders')} />
                    <path d="M172 118 C188 120 197 132 196 148 C189 153 179 148 173 137 Z" fill={fillColor('shoulders')} />
                  </g>

                  {/* Chest (Pectorals) */}
                  <g
                    onClick={() => setSelectedId('chest')}
                    className={`muscle-part ${selectedId === 'chest' ? 'active' : ''}`}
                    filter={selectedId === 'chest' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M96 130 C110 128 126 132 133 141 L133 168 C118 171 98 167 92 155 C90 144 92 135 96 130 Z" fill={fillColor('chest')} />
                    <path d="M174 130 C160 128 144 132 137 141 L137 168 C152 171 172 167 178 155 C180 144 178 135 174 130 Z" fill={fillColor('chest')} />
                  </g>

                  {/* Biceps */}
                  <g
                    onClick={() => setSelectedId('biceps')}
                    className={`muscle-part ${selectedId === 'biceps' ? 'active' : ''}`}
                    filter={selectedId === 'biceps' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M75 150 C67 163 62 178 61 193 L72 195 C79 182 84 166 86 151 Z" fill={fillColor('biceps')} />
                    <path d="M195 150 C203 163 208 178 209 193 L198 195 C191 182 186 166 184 151 Z" fill={fillColor('biceps')} />
                  </g>

                  {/* Forearms */}
                  <g
                    onClick={() => setSelectedId('forearms')}
                    className={`muscle-part ${selectedId === 'forearms' ? 'active' : ''}`}
                    filter={selectedId === 'forearms' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M60 197 C51 212 45 227 40 243 L49 246 C57 231 65 215 70 199 Z" fill={fillColor('forearms')} />
                    <path d="M210 197 C219 212 225 227 230 243 L221 246 C213 231 205 215 200 199 Z" fill={fillColor('forearms')} />
                  </g>

                  {/* Abs & Core */}
                  <g
                    onClick={() => setSelectedId('abs')}
                    className={`muscle-part ${selectedId === 'abs' ? 'active' : ''}`}
                    filter={selectedId === 'abs' ? 'url(#muscleGlow)' : undefined}
                  >
                    <rect x="115" y="172" width="18" height="14" rx="4" fill={fillColor('abs')} />
                    <rect x="137" y="172" width="18" height="14" rx="4" fill={fillColor('abs')} />
                    <rect x="115" y="188" width="18" height="14" rx="4" fill={fillColor('abs')} />
                    <rect x="137" y="188" width="18" height="14" rx="4" fill={fillColor('abs')} />
                    <rect x="116" y="204" width="17" height="15" rx="4" fill={fillColor('abs')} />
                    <rect x="137" y="204" width="17" height="15" rx="4" fill={fillColor('abs')} />
                    <path d="M100 174 C101 193 104 210 110 223 L115 219 C112 204 111 189 112 173 Z" fill={fillColor('abs')} opacity="0.82" />
                    <path d="M170 174 C169 193 166 210 160 223 L155 219 C158 204 159 189 158 173 Z" fill={fillColor('abs')} opacity="0.82" />
                  </g>

                  {/* Quads */}
                  <g
                    onClick={() => setSelectedId('quads')}
                    className={`muscle-part ${selectedId === 'quads' ? 'active' : ''}`}
                    filter={selectedId === 'quads' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M96 270 C90 296 93 324 103 340 L121 338 C126 318 125 292 119 270 Z" fill={fillColor('quads')} />
                    <path d="M174 270 C180 296 177 324 167 340 L149 338 C144 318 145 292 151 270 Z" fill={fillColor('quads')} />
                  </g>

                  {/* Calves */}
                  <g
                    onClick={() => setSelectedId('calves')}
                    className={`muscle-part ${selectedId === 'calves' ? 'active' : ''}`}
                    filter={selectedId === 'calves' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M95 358 C88 378 90 400 97 420 L108 420 C114 400 116 378 112 358 Z" fill={fillColor('calves')} />
                    <path d="M175 358 C182 378 180 400 173 420 L162 420 C156 400 154 378 158 358 Z" fill={fillColor('calves')} />
                  </g>
                </>
              ) : (
                <>
                  {/* Upper Back & Traps */}
                  <g
                    onClick={() => setSelectedId('traps')}
                    className={`muscle-part ${selectedId === 'traps' ? 'active' : ''}`}
                    filter={selectedId === 'traps' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M121 102 L135 96 L149 102 L176 122 C167 137 152 148 135 154 C118 148 103 137 94 122 Z" fill={fillColor('traps')} />
                    <path d="M94 118 C80 120 71 130 70 144 L86 151 C91 140 96 130 98 122 Z" fill={fillColor('traps')} opacity="0.88" />
                    <path d="M176 118 C190 120 199 130 200 144 L184 151 C179 140 174 130 172 122 Z" fill={fillColor('traps')} opacity="0.88" />
                  </g>

                  {/* Lats */}
                  <g
                    onClick={() => setSelectedId('lats')}
                    className={`muscle-part ${selectedId === 'lats' ? 'active' : ''}`}
                    filter={selectedId === 'lats' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M88 144 C103 146 120 152 133 162 L133 204 L104 198 C93 182 87 162 88 144 Z" fill={fillColor('lats')} />
                    <path d="M182 144 C167 146 150 152 137 162 L137 204 L166 198 C177 182 183 162 182 144 Z" fill={fillColor('lats')} />
                  </g>

                  {/* Triceps */}
                  <g
                    onClick={() => setSelectedId('triceps')}
                    className={`muscle-part ${selectedId === 'triceps' ? 'active' : ''}`}
                    filter={selectedId === 'triceps' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M70 146 C64 162 63 178 65 194 L79 192 C83 176 84 160 81 147 Z" fill={fillColor('triceps')} />
                    <path d="M200 146 C206 162 207 178 205 194 L191 192 C187 176 186 160 189 147 Z" fill={fillColor('triceps')} />
                  </g>

                  {/* Glutes */}
                  <g
                    onClick={() => setSelectedId('glutes')}
                    className={`muscle-part ${selectedId === 'glutes' ? 'active' : ''}`}
                    filter={selectedId === 'glutes' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M95 228 L133 230 L133 274 C115 278 97 272 91 256 C89 245 91 236 95 228 Z" fill={fillColor('glutes')} />
                    <path d="M175 228 L137 230 L137 274 C155 278 173 272 179 256 C181 245 179 236 175 228 Z" fill={fillColor('glutes')} />
                  </g>

                  {/* Hamstrings */}
                  <g
                    onClick={() => setSelectedId('hamstrings')}
                    className={`muscle-part ${selectedId === 'hamstrings' ? 'active' : ''}`}
                    filter={selectedId === 'hamstrings' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M93 282 C90 304 93 326 101 342 L119 342 C123 322 123 302 118 282 Z" fill={fillColor('hamstrings')} />
                    <path d="M177 282 C180 304 177 326 169 342 L151 342 C147 322 147 302 152 282 Z" fill={fillColor('hamstrings')} />
                  </g>

                  {/* Calves */}
                  <g
                    onClick={() => setSelectedId('calves')}
                    className={`muscle-part ${selectedId === 'calves' ? 'active' : ''}`}
                    filter={selectedId === 'calves' ? 'url(#muscleGlow)' : undefined}
                  >
                    <path d="M94 358 C87 376 89 396 96 420 L107 420 C113 398 114 378 109 358 Z" fill={fillColor('calves')} />
                    <path d="M176 358 C183 376 181 396 174 420 L163 420 C157 398 156 378 161 358 Z" fill={fillColor('calves')} />
                  </g>
                </>
              )}

              {activeSpot && (
                <g className="muscle-hotspot-reticle" pointerEvents="none">
                  <circle cx={activeSpot[0]} cy={activeSpot[1]} r="9" className="hotspot-ring" />
                  <circle cx={activeSpot[0]} cy={activeSpot[1]} r="3.5" className="hotspot-dot" />
                </g>
              )}
            </svg>
          </div>
          <div className="stamp-grid" style={{ marginTop: 10 }}>
            {MUSCLE_GROUPS[side].map((m) => (
              <button
                key={m.id}
                type="button"
                className={selectedId === m.id ? 'btn-primary small' : 'btn-outline small'}
                onClick={() => setSelectedId(m.id)}
              >
                {m.name}
              </button>
            ))}
          </div>
        </div>

        <div className="muscle-detail-pane">
          <div className="muscle-detail-anim" key={activeMuscle.id}>
            <h4>{activeMuscle.name}</h4>
            <p className="muscle-tip">{activeMuscle.tip}</p>
            <div className="workout-detail-box">
              <small>RECOMMENDED EXERCISES · {activeMuscle.reps}</small>
              <ul className="workout-step-list">
                {activeMuscle.exercises.map((ex) => <li key={ex}>{ex}</li>)}
              </ul>
            </div>
          </div>

          <form className="form-grid" onSubmit={saveFocus}>
            <label className="field">
              <span>Training Priority</span>
              <select value={targetLevel} onChange={(e) => setTargetLevel(e.target.value)}>
                <option value="Priority">Priority</option>
                <option value="Moderate">Moderate</option>
                <option value="Light">Light</option>
              </select>
            </label>
            <label className="field">
              <span>Focus Note</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Focus on slow reps" />
            </label>
            <div className="form-actions">
              {savedFocus && (
                <button className="btn-outline small" onClick={removeFocus} disabled={busy} type="button">
                  Clear
                </button>
              )}
              <button className="btn-primary small" disabled={busy} type="submit">
                <Check size={14} /> {busy ? 'Saving…' : 'Save Focus'}
              </button>
            </div>
          </form>

          {relatedWorkouts.length > 0 && (
            <div className="attendance-subblock">
              <div className="attendance-subhead">
                <span>Matching Workouts</span>
                <small>{relatedWorkouts.length}</small>
              </div>
              {relatedWorkouts.slice(0, 3).map((w) => (
                <div className="attendance-row" key={w._id}>
                  <div className="mini-name">
                    <b>{w.title} ({w.day})</b>
                    <small>{w.sets} · {w.details}</small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function WorkoutReplayFeature({ token, onNotify }) {
  const [data, setData] = useState({ replays: [], workouts: [] });
  const [activeWorkout, setActiveWorkout] = useState(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [rating, setRating] = useState(4);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiRequest('/premium/replays', token);
    setData(res);
    if (!activeWorkout && res.workouts?.length) {
      setActiveWorkout(res.workouts[0]);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [playing]);

  const steps = activeWorkout
    ? String(activeWorkout.details || activeWorkout.title)
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const safeSteps = steps.length ? steps : ['Warm-up & Mobility', 'Main Strength Set', 'Cool Down'];

  const startReplay = (w) => {
    setActiveWorkout(w);
    setStepIdx(0);
    setSeconds(0);
    setPlaying(true);
  };

  const saveReplay = async () => {
    if (!activeWorkout) return;
    setBusy(true);
    setPlaying(false);
    try {
      const mins = Math.max(1, Math.round(seconds / 60) || 15);
      const res = await apiRequest('/premium/replays', token, {
        method: 'POST',
        body: JSON.stringify({
          workoutId: activeWorkout._id,
          title: activeWorkout.title,
          durationMinutes: mins,
          completedSteps: Math.min(safeSteps.length, stepIdx + 1),
          totalSteps: safeSteps.length,
          effortRating: rating,
          notes,
        }),
      });
      onNotify?.(res.message);
      setNotes('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <div className="panel">
      <PanelHeader title="Workout Replay" subtitle="Step-by-step guided workout player and session replay log" />

      {data.workouts.length > 0 && (
        <div className="row-actions" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
          <select
            className="inline-select"
            style={{ flex: 1 }}
            value={activeWorkout?._id || ''}
            onChange={(e) => {
              const found = data.workouts.find((w) => w._id === e.target.value);
              if (found) startReplay(found);
            }}
          >
            {data.workouts.map((w) => (
              <option key={w._id} value={w._id}>{w.title} ({w.day})</option>
            ))}
          </select>
          <button className="btn-outline small" onClick={() => { setStepIdx(0); setSeconds(0); setPlaying(false); }} type="button">
            <RotateCcw size={14} /> Reset
          </button>
        </div>
      )}

      {activeWorkout ? (
        <div className="replay-player">
          <div className="replay-head">
            <div>
              <small>STEP {stepIdx + 1} OF {safeSteps.length}</small>
              <h4>{safeSteps[stepIdx]}</h4>
              <p>{activeWorkout.sets || '3 sets of 12 reps'}</p>
            </div>
            <div className="replay-timer">{mm}:{ss}</div>
          </div>

          <div className="goal-track" style={{ margin: '10px 0 14px' }}>
            <span style={{ width: `${Math.round(((stepIdx + 1) / safeSteps.length) * 100)}%` }} />
          </div>

          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <button className="btn-primary small" onClick={() => setPlaying(!playing)} type="button">
              {playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
            </button>
            <button
              className="btn-outline small"
              disabled={stepIdx >= safeSteps.length - 1}
              onClick={() => setStepIdx((i) => Math.min(safeSteps.length - 1, i + 1))}
              type="button"
            >
              <SkipForward size={14} /> Next Exercise
            </button>
            <select className="inline-select" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
              {[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>Effort: {r}/5</option>)}
            </select>
            <input
              className="inline-input"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Session note"
            />
            <button className="btn-primary small" onClick={saveReplay} disabled={busy} type="button">
              <Check size={14} /> Save Replay
            </button>
          </div>
        </div>
      ) : (
        <div className="empty-state">Create or assign a workout plan first to use Workout Replay.</div>
      )}

      <div className="attendance-subblock">
        <div className="attendance-subhead">
          <span>Saved Replays</span>
          <small>{data.replays.length}</small>
        </div>
        <div className="attendance-scroll">
          {data.replays.map((r) => (
            <div className="attendance-row" key={r._id}>
              <div className="workout-icon"><Dumbbell size={16} /></div>
              <div className="mini-name">
                <b>{r.title}</b>
                <small>
                  {fmtDate(r.replayedAt)} {fmtTime(r.replayedAt)} · {r.completedSteps}/{r.totalSteps} steps · {r.durationMinutes} min · Effort {r.effortRating}/5
                </small>
              </div>
            </div>
          ))}
          {!data.replays.length && <div className="empty-state">No workout replays saved yet.</div>}
        </div>
      </div>
    </div>
  );
}

export function WorkoutMusicZoneFeature({ token, user, onNotify }) {
  const [tracks, setTracks] = useState([]);
  const [moodFilter, setMoodFilter] = useState('All');
  const [playingId, setPlayingId] = useState('');
  const [muted, setMuted] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ title: '', artist: '', mood: 'Heavy Lift', bpm: 128, externalUrl: '' });
  const [busy, setBusy] = useState(false);

  const audioCtxRef = useRef(null);
  const timerRef = useRef(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const load = async () => {
    const res = await apiRequest('/premium/music', token);
    setTracks(res.tracks || []);
  };

  useEffect(() => {
    load();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      audioCtxRef.current?.close?.().catch(() => {});
    };
  }, []);

  const stopBeat = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setPlayingId('');
  };

  const togglePlay = (track) => {
    if (playingId === track._id) {
      stopBeat();
      return;
    }
    stopBeat();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      onNotify?.('Audio playback is not supported in this browser');
      return;
    }
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    let beatIndex = 0;
    const playTick = () => {
      if (mutedRef.current || !audioCtxRef.current) return;
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const isDownbeat = beatIndex % 4 === 0;
      osc.type = isDownbeat ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(isDownbeat ? 110 : 440, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 48 : 220, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(isDownbeat ? 0.25 : 0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.11);
      beatIndex++;
    };

    playTick();
    const intervalMs = Math.max(250, Math.round((60 / (track.bpm || 128)) * 1000));
    timerRef.current = setInterval(playTick, intervalMs);
    setPlayingId(track._id);
  };

  const addTrack = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/premium/music', token, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      onNotify?.(res.message);
      setForm({ title: '', artist: '', mood: 'Heavy Lift', bpm: 128, externalUrl: '' });
      setShowAdd(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleLike = async (id) => {
    await apiRequest(`/premium/music/${id}/like`, token, { method: 'POST' });
    await load();
  };

  const deleteTrack = async (id) => {
    if (playingId === id) stopBeat();
    await apiRequest(`/premium/music/${id}`, token, { method: 'DELETE' });
    await load();
  };

  const moods = ['All', 'HIIT', 'Heavy Lift', 'Cardio', 'Cool Down'];
  const visible = tracks.filter((t) => moodFilter === 'All' || t.mood === moodFilter);

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Workout Music Zone</h3>
          <p>Live BPM tempo beats &amp; shared gym tracks</p>
        </div>
        <div className="notice-actions">
          <button className="icon-btn small" onClick={() => setMuted(!muted)} title={muted ? 'Unmute' : 'Mute'} type="button">
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <select className="inline-select" value={moodFilter} onChange={(e) => setMoodFilter(e.target.value)}>
            {moods.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <button className="btn-primary small" onClick={() => setShowAdd(!showAdd)} type="button">
            <Plus size={14} /> Add Track
          </button>
        </div>
      </div>

      {showAdd && (
        <form className="form-grid" style={{ marginBottom: 14 }} onSubmit={addTrack}>
          <label className="field">
            <span>Track Title</span>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required placeholder="e.g. Deadlift Drive" />
          </label>
          <label className="field">
            <span>Artist / Mix</span>
            <input value={form.artist} onChange={(e) => setForm({ ...form, artist: e.target.value })} placeholder="e.g. Gym Mix" />
          </label>
          <label className="field">
            <span>Mood</span>
            <select value={form.mood} onChange={(e) => setForm({ ...form, mood: e.target.value })}>
              {moods.filter((m) => m !== 'All').map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Tempo (BPM)</span>
            <input type="number" min={60} max={200} value={form.bpm} onChange={(e) => setForm({ ...form, bpm: e.target.value })} />
          </label>
          <div className="form-actions">
            <button className="btn-primary small" disabled={busy} type="submit">Save Track</button>
          </div>
        </form>
      )}

      <div className="attendance-scroll">
        {visible.map((t) => {
          const isPlaying = playingId === t._id;
          const liked = (t.likes || []).some((id) => String(id) === String(user?._id));
          const canDelete = user?.role === 'owner' || String(t.addedBy?._id || t.addedBy) === String(user?._id);
          return (
            <div className="attendance-row" key={t._id}>
              <button className={isPlaying ? 'btn-primary small' : 'btn-outline small'} onClick={() => togglePlay(t)} type="button">
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <div className="mini-name">
                <b>{t.title}</b>
                <small>{t.artist} · {t.mood} · {t.bpm} BPM</small>
              </div>
              <div className="row-actions">
                <button className={`btn-outline small ${liked ? 'liked-btn' : ''}`} onClick={() => toggleLike(t._id)} type="button">
                  <Heart size={13} /> {t.likes?.length || 0}
                </button>
                {canDelete && (
                  <button className="icon-btn small danger-hover" onClick={() => deleteTrack(t._id)} type="button">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PersonalRecordWallFeature({ token, user, clients = [], onNotify }) {
  const isStaff = ['owner', 'trainer'].includes(user?.role);
  const [data, setData] = useState({ myRecords: [], gymWall: [] });
  const [tab, setTab] = useState('wall');
  const [exercise, setExercise] = useState('Bench Press');
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState('kg');
  const [notes, setNotes] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiRequest('/premium/prs', token);
    setData(res);
  };

  useEffect(() => { load(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/premium/prs', token, {
        method: 'POST',
        body: JSON.stringify({
          exercise,
          value: Number(value),
          unit,
          notes,
          ...(isStaff && targetUserId ? { targetUserId } : {}),
        }),
      });
      onNotify?.(res.message);
      setValue('');
      setNotes('');
      await load();
    } catch (err) {
      onNotify?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const verifyPr = async (id) => {
    await apiRequest(`/premium/prs/${id}/verify`, token, { method: 'PATCH' });
    onNotify?.('PR verified');
    await load();
  };

  const deletePr = async (id) => {
    await apiRequest(`/premium/prs/${id}`, token, { method: 'DELETE' });
    await load();
  };

  const list = tab === 'mine' ? data.myRecords : data.gymWall;

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Personal Record (PR) Wall</h3>
          <p>Log your heaviest lifts &amp; best times</p>
        </div>
        <div className="row-actions">
          <button className={tab === 'wall' ? 'btn-primary small' : 'btn-outline small'} onClick={() => setTab('wall')} type="button">
            Gym Wall
          </button>
          <button className={tab === 'mine' ? 'btn-primary small' : 'btn-outline small'} onClick={() => setTab('mine')} type="button">
            My PRs ({data.myRecords.length})
          </button>
        </div>
      </div>

      <form className="form-grid" style={{ marginBottom: 14 }} onSubmit={submit}>
        <label className="field">
          <span>Exercise</span>
          <input value={exercise} onChange={(e) => setExercise(e.target.value)} required placeholder="e.g. Bench Press" />
        </label>
        <label className="field">
          <span>Best Score</span>
          <div className="row-actions">
            <input type="number" step="0.5" min="0.5" value={value} onChange={(e) => setValue(e.target.value)} required placeholder="e.g. 80" style={{ flex: 1 }} />
            <select value={unit} onChange={(e) => setUnit(e.target.value)} style={{ width: 90 }}>
              <option value="kg">kg</option>
              <option value="reps">reps</option>
              <option value="sec">sec</option>
              <option value="km">km</option>
            </select>
          </div>
        </label>
        {isStaff && clients.length > 0 && (
          <label className="field">
            <span>Member (optional)</span>
            <select value={targetUserId} onChange={(e) => setTargetUserId(e.target.value)}>
              <option value="">Myself</option>
              {clients.map((c) => <option key={c._id} value={c._id}>{c.name} (ID {c.memberId || '—'})</option>)}
            </select>
          </label>
        )}
        <label className="field">
          <span>Note</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Clean form, no belt" />
        </label>
        <div className="form-actions">
          <button className="btn-primary small" disabled={busy} type="submit">
            <Trophy size={14} /> {busy ? 'Logging…' : 'Log PR'}
          </button>
        </div>
      </form>

      <div className="attendance-scroll">
        {list.map((pr) => {
          const ownerId = pr.userId?._id || pr.userId;
          const canDelete = user?.role === 'owner' || String(ownerId) === String(user?._id);
          return (
            <div className="attendance-row" key={pr._id}>
              <div className="workout-icon"><Trophy size={16} /></div>
              <div className="mini-name">
                <b>{pr.exercise} — {pr.value} {pr.unit}</b>
                <small>
                  {pr.userId?.name || user?.name} · {fmtDate(pr.recordedAt)}
                  {pr.notes ? ` · ${pr.notes}` : ''}
                </small>
              </div>
              <div className="row-actions">
                {pr.verified ? (
                  <span className="status-pill success"><ShieldCheck size={11} /> Verified</span>
                ) : isStaff ? (
                  <button className="btn-outline small" onClick={() => verifyPr(pr._id)} type="button">Verify</button>
                ) : (
                  <span className="status-pill neutral">Logged</span>
                )}
                {canDelete && (
                  <button className="icon-btn small danger-hover" onClick={() => deletePr(pr._id)} type="button">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {!list.length && <div className="empty-state">No Personal Records logged yet.</div>}
      </div>
    </div>
  );
}
