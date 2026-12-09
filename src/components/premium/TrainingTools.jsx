import React, { useEffect, useRef, useState } from 'react';
import {
  Check, Dumbbell, Heart, Music, Pause, Play, Plus, RotateCcw,
  ShieldCheck, SkipForward, Trash2, Trophy, Volume2, VolumeX,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { fmtDate, fmtTime } from '../../utils';
import { PanelHeader } from '../Shared';

const MUSCLE_GROUPS = {
  front: [
    { id: 'shoulders', name: 'Shoulders', exercises: ['Overhead Dumbbell Press', 'Lateral Raises', 'Front Raises'], reps: '3 sets × 12 reps', tip: 'Keep your core tight and avoid shrugging.' },
    { id: 'chest', name: 'Chest', exercises: ['Bench Press', 'Incline Dumbbell Press', 'Push-Ups'], reps: '3 sets × 10–12 reps', tip: 'Lower slowly and squeeze at the top.' },
    { id: 'biceps', name: 'Biceps', exercises: ['Dumbbell Curls', 'Hammer Curls', 'EZ-Bar Curls'], reps: '3 sets × 12 reps', tip: 'Keep elbows pinned by your sides.' },
    { id: 'abs', name: 'Abs & Core', exercises: ['Plank Hold', 'Hanging Leg Raises', 'Bicycle Crunches'], reps: '3 sets × 30–45 sec', tip: 'Breathe steadily and brace your stomach.' },
    { id: 'forearms', name: 'Forearms', exercises: ['Wrist Curls', 'Farmer Walk', 'Reverse Curls'], reps: '3 sets × 15 reps', tip: 'Control the wrist movement slowly.' },
    { id: 'quads', name: 'Quads', exercises: ['Barbell Squats', 'Leg Press', 'Walking Lunges'], reps: '4 sets × 10–12 reps', tip: 'Push through mid-foot and keep knees aligned.' },
    { id: 'calves', name: 'Calves', exercises: ['Standing Calf Raises', 'Seated Calf Raises', 'Jump Rope'], reps: '3 sets × 15–20 reps', tip: 'Pause 1 second at the top of each rep.' },
  ],
  back: [
    { id: 'traps', name: 'Upper Back & Traps', exercises: ['Barbell Shrugs', 'Face Pulls', 'Seated Rows'], reps: '3 sets × 12 reps', tip: 'Pull shoulder blades back and down.' },
    { id: 'lats', name: 'Lats', exercises: ['Lat Pulldowns', 'Pull-Ups', 'Single-Arm Dumbbell Row'], reps: '3 sets × 10–12 reps', tip: 'Pull with your elbows rather than your hands.' },
    { id: 'triceps', name: 'Triceps', exercises: ['Rope Pushdowns', 'Overhead Extension', 'Bench Dips'], reps: '3 sets × 12 reps', tip: 'Lock out cleanly without flaring elbows.' },
    { id: 'glutes', name: 'Glutes', exercises: ['Hip Thrusts', 'Bulgarian Split Squats', 'Glute Bridges'], reps: '3 sets × 12 reps', tip: 'Pause and squeeze at the top.' },
    { id: 'hamstrings', name: 'Hamstrings', exercises: ['Romanian Deadlifts', 'Seated Leg Curls', 'Good Mornings'], reps: '3 sets × 10–12 reps', tip: 'Hinge at the hips with a flat back.' },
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
    if (id === selectedId) return '#F04452';
    if (focuses.some((f) => f.muscleId === id)) return 'rgba(240, 68, 82, 0.45)';
    return 'rgba(255, 255, 255, 0.16)';
  };

  const relatedWorkouts = workouts.filter((w) =>
    `${w.title} ${w.details}`.toLowerCase().includes(activeMuscle.name.split(' ')[0].toLowerCase())
  );

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Muscle Map Explorer</h3>
          <p>Tap any muscle group to explore exercises and save your training focus</p>
        </div>
        <div className="row-actions">
          <button className={side === 'front' ? 'btn-primary small' : 'btn-outline small'} onClick={() => { setSide('front'); setSelectedId('chest'); }} type="button">
            Front
          </button>
          <button className={side === 'back' ? 'btn-primary small' : 'btn-outline small'} onClick={() => { setSide('back'); setSelectedId('lats'); }} type="button">
            Back
          </button>
        </div>
      </div>

      <div className="muscle-explorer-grid">
        <div className="muscle-svg-box">
          <svg viewBox="0 0 240 420" className="muscle-svg" role="img" aria-label="Realistic muscular male anatomy map">
            <defs>
              <linearGradient id="bodyBaseGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#35363f" />
                <stop offset="50%" stopColor="#26272e" />
                <stop offset="100%" stopColor="#1b1c22" />
              </linearGradient>
              <filter id="muscleGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="0" stdDeviation="3.5" floodColor="#F04452" floodOpacity="0.65" />
              </filter>
            </defs>

            {/* Full Athletic Male Silhouette */}
            <path
              d="M120 14
                 C108 14 101 23 102 36 C103 46 108 53 111 56
                 L108 66 C94 69 78 72 64 81 C51 89 45 103 42 124
                 L36 164 L27 204 C24 214 23 226 27 234 C31 238 37 234 38 224
                 L43 206 L53 166 L61 128 C64 140 69 162 71 182
                 L68 206 C62 224 61 258 67 294 L72 346 L70 388 L64 404 C62 409 74 411 82 408
                 L87 390 L93 344 L98 292 L106 236 L116 218 L124 218 L134 236
                 L142 292 L147 344 L153 390 L158 408 C166 411 178 409 176 404
                 L170 388 L168 346 L173 294 C179 258 178 224 172 206
                 L169 182 C171 162 176 140 179 128 L187 166 L197 206 L202 224
                 C203 234 209 238 213 234 C217 226 216 214 213 204
                 L204 164 L198 124 C195 103 189 89 176 81 C162 72 146 69 132 66
                 L129 56 C132 53 137 46 138 36 C139 23 132 14 120 14 Z"
              fill="url(#bodyBaseGrad)"
              stroke="rgba(255,255,255,0.2)"
              strokeWidth="1.3"
            />
            {/* Jaw / Facial / Neck Definition */}
            <path
              d="M108 55 Q120 62 132 55 M106 67 Q120 75 134 67"
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1"
            />

            {side === 'front' ? (
              <>
                {/* Shoulders (Deltoid Caps) */}
                <g
                  onClick={() => setSelectedId('shoulders')}
                  className={`muscle-part ${selectedId === 'shoulders' ? 'active' : ''}`}
                  filter={selectedId === 'shoulders' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M78 73 C63 75 51 84 47 98 C45 107 49 116 58 117 C65 110 72 98 78 86 Z"
                    fill={fillColor('shoulders')}
                  />
                  <path
                    d="M162 73 C177 75 189 84 193 98 C195 107 191 116 182 117 C175 110 168 98 162 86 Z"
                    fill={fillColor('shoulders')}
                  />
                </g>

                {/* Chest (Sculpted Pectorals) */}
                <g
                  onClick={() => setSelectedId('chest')}
                  className={`muscle-part ${selectedId === 'chest' ? 'active' : ''}`}
                  filter={selectedId === 'chest' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M80 76 C92 75 107 79 118 87 L118 114 C104 118 86 116 76 105 C73 96 75 84 80 76 Z"
                    fill={fillColor('chest')}
                  />
                  <path
                    d="M160 76 C148 75 133 79 122 87 L122 114 C136 118 154 116 164 105 C167 96 165 84 160 76 Z"
                    fill={fillColor('chest')}
                  />
                </g>

                {/* Biceps (Arm Peaks) */}
                <g
                  onClick={() => setSelectedId('biceps')}
                  className={`muscle-part ${selectedId === 'biceps' ? 'active' : ''}`}
                  filter={selectedId === 'biceps' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M47 118 C43 130 42 146 46 158 L57 156 C62 144 63 130 60 119 Z"
                    fill={fillColor('biceps')}
                  />
                  <path
                    d="M193 118 C197 130 198 146 194 158 L183 156 C178 144 177 130 180 119 Z"
                    fill={fillColor('biceps')}
                  />
                </g>

                {/* Forearms */}
                <g
                  onClick={() => setSelectedId('forearms')}
                  className={`muscle-part ${selectedId === 'forearms' ? 'active' : ''}`}
                  filter={selectedId === 'forearms' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M44 162 C38 176 34 192 31 206 L39 208 C45 194 51 178 55 162 Z"
                    fill={fillColor('forearms')}
                  />
                  <path
                    d="M196 162 C202 176 206 192 209 206 L201 208 C195 194 189 178 185 162 Z"
                    fill={fillColor('forearms')}
                  />
                </g>

                {/* Abs & Core (6-Pack + Oblique Lines) */}
                <g
                  onClick={() => setSelectedId('abs')}
                  className={`muscle-part ${selectedId === 'abs' ? 'active' : ''}`}
                  filter={selectedId === 'abs' ? 'url(#muscleGlow)' : undefined}
                >
                  <rect x="97" y="121" width="20" height="14" rx="4" fill={fillColor('abs')} />
                  <rect x="123" y="121" width="20" height="14" rx="4" fill={fillColor('abs')} />
                  <rect x="97" y="138" width="20" height="14" rx="4" fill={fillColor('abs')} />
                  <rect x="123" y="138" width="20" height="14" rx="4" fill={fillColor('abs')} />
                  <rect x="98" y="155" width="19" height="15" rx="5" fill={fillColor('abs')} />
                  <rect x="123" y="155" width="19" height="15" rx="5" fill={fillColor('abs')} />
                  <path d="M99 173 L117 173 L117 192 L106 188 Z" fill={fillColor('abs')} />
                  <path d="M141 173 L123 173 L123 192 L134 188 Z" fill={fillColor('abs')} />
                  <path d="M77 125 C77 148 80 170 86 186 L93 182 C90 164 89 144 91 124 Z" fill={fillColor('abs')} opacity="0.78" />
                  <path d="M163 125 C163 148 160 170 154 186 L147 182 C150 164 151 144 149 124 Z" fill={fillColor('abs')} opacity="0.78" />
                </g>

                {/* Quads (Outer Sweep + Teardrop) */}
                <g
                  onClick={() => setSelectedId('quads')}
                  className={`muscle-part ${selectedId === 'quads' ? 'active' : ''}`}
                  filter={selectedId === 'quads' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M72 208 C65 232 65 266 74 294 L94 294 C101 272 104 240 100 212 Z"
                    fill={fillColor('quads')}
                  />
                  <path
                    d="M168 208 C175 232 175 266 166 294 L146 294 C139 272 136 240 140 212 Z"
                    fill={fillColor('quads')}
                  />
                </g>

                {/* Calves (Front Tibialis / Inner Calf) */}
                <g
                  onClick={() => setSelectedId('calves')}
                  className={`muscle-part ${selectedId === 'calves' ? 'active' : ''}`}
                  filter={selectedId === 'calves' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M73 314 C69 332 70 352 75 376 L87 376 C92 354 94 334 90 314 Z"
                    fill={fillColor('calves')}
                  />
                  <path
                    d="M167 314 C171 332 170 352 165 376 L153 376 C148 354 146 334 150 314 Z"
                    fill={fillColor('calves')}
                  />
                </g>
              </>
            ) : (
              <>
                {/* Upper Back & Traps + Rear Delts */}
                <g
                  onClick={() => setSelectedId('traps')}
                  className={`muscle-part ${selectedId === 'traps' ? 'active' : ''}`}
                  filter={selectedId === 'traps' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M108 62 L120 58 L132 62 L158 78 C154 92 140 106 120 116 C100 106 86 92 82 78 Z"
                    fill={fillColor('traps')}
                  />
                  <path
                    d="M77 75 C62 78 51 86 48 99 L63 110 C70 100 76 89 80 80 Z"
                    fill={fillColor('traps')}
                    opacity="0.85"
                  />
                  <path
                    d="M163 75 C178 78 189 86 192 99 L177 110 C170 100 164 89 160 80 Z"
                    fill={fillColor('traps')}
                    opacity="0.85"
                  />
                </g>

                {/* Lats (Wide V-Taper Wings) */}
                <g
                  onClick={() => setSelectedId('lats')}
                  className={`muscle-part ${selectedId === 'lats' ? 'active' : ''}`}
                  filter={selectedId === 'lats' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M74 104 C88 106 105 112 118 122 L118 168 L90 164 C78 146 72 126 74 104 Z"
                    fill={fillColor('lats')}
                  />
                  <path
                    d="M166 104 C152 106 135 112 122 122 L122 168 L150 164 C162 146 168 126 166 104 Z"
                    fill={fillColor('lats')}
                  />
                </g>

                {/* Triceps (Horseshoe Back of Arms) */}
                <g
                  onClick={() => setSelectedId('triceps')}
                  className={`muscle-part ${selectedId === 'triceps' ? 'active' : ''}`}
                  filter={selectedId === 'triceps' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M47 114 C42 129 42 145 46 159 L59 156 C63 142 63 127 59 114 Z"
                    fill={fillColor('triceps')}
                  />
                  <path
                    d="M193 114 C198 129 198 145 194 159 L181 156 C177 142 177 127 181 114 Z"
                    fill={fillColor('triceps')}
                  />
                </g>

                {/* Glutes */}
                <g
                  onClick={() => setSelectedId('glutes')}
                  className={`muscle-part ${selectedId === 'glutes' ? 'active' : ''}`}
                  filter={selectedId === 'glutes' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M75 174 L118 176 L118 214 C100 220 80 214 72 200 C70 190 71 181 75 174 Z"
                    fill={fillColor('glutes')}
                  />
                  <path
                    d="M165 174 L122 176 L122 214 C140 220 160 214 168 200 C170 190 169 181 165 174 Z"
                    fill={fillColor('glutes')}
                  />
                </g>

                {/* Hamstrings */}
                <g
                  onClick={() => setSelectedId('hamstrings')}
                  className={`muscle-part ${selectedId === 'hamstrings' ? 'active' : ''}`}
                  filter={selectedId === 'hamstrings' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M71 218 C67 244 68 272 75 294 L95 294 C101 272 103 244 100 220 Z"
                    fill={fillColor('hamstrings')}
                  />
                  <path
                    d="M169 218 C173 244 172 272 165 294 L145 294 C139 272 137 244 140 220 Z"
                    fill={fillColor('hamstrings')}
                  />
                </g>

                {/* Calves (Diamond Gastrocnemius) */}
                <g
                  onClick={() => setSelectedId('calves')}
                  className={`muscle-part ${selectedId === 'calves' ? 'active' : ''}`}
                  filter={selectedId === 'calves' ? 'url(#muscleGlow)' : undefined}
                >
                  <path
                    d="M73 310 C67 328 69 348 76 368 L88 368 C94 348 95 328 90 310 Z"
                    fill={fillColor('calves')}
                  />
                  <path
                    d="M167 310 C173 328 171 348 164 368 L152 368 C146 348 145 328 150 310 Z"
                    fill={fillColor('calves')}
                  />
                </g>
              </>
            )}
          </svg>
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
          <h4>{activeMuscle.name}</h4>
          <p className="muscle-tip">{activeMuscle.tip}</p>
          <div className="workout-detail-box">
            <small>RECOMMENDED EXERCISES · {activeMuscle.reps}</small>
            <ul className="workout-step-list">
              {activeMuscle.exercises.map((ex) => <li key={ex}>{ex}</li>)}
            </ul>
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
