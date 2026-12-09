import React, { useState } from 'react';
import { Check, Dumbbell, Loader2, Plus, Sparkles, Utensils } from 'lucide-react';
import { apiRequest } from '../api';
import { formatTime12 } from '../utils';
import { PanelHeader } from './Shared';

export function AiCoachPage({
  token,
  user,
  clients = [],
  onApplyWorkout,
  onApplyDiet,
  onNotify,
}) {
  const isClient = user?.role === 'client';
  const [clientId, setClientId] = useState(isClient ? user?._id || '' : (clients[0]?._id || ''));
  const [type, setType] = useState('both');
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [addedWorkouts, setAddedWorkouts] = useState({});
  const [addedDiets, setAddedDiets] = useState({});

  const selectedClient = isClient ? user : (clients.find((c) => c._id === clientId) || clients[0]);
  const canApply = !isClient && Boolean(onApplyWorkout) && Boolean(onApplyDiet);

  const generate = async (e) => {
    e.preventDefault();
    const targetId = isClient ? user?._id : (clientId || clients[0]?._id);
    if (!targetId) {
      setError('No client profile found.');
      return;
    }
    setBusy(true);
    setError('');
    setAddedWorkouts({});
    setAddedDiets({});
    try {
      const data = await apiRequest('/ai/suggest', token, {
        method: 'POST',
        body: JSON.stringify({ clientId: targetId, type, goal }),
      });
      setResult({ ...data, targetClientId: targetId });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const addWorkoutItem = async (w, idx) => {
    if (!result?.targetClientId) return;
    const ok = await onApplyWorkout({
      clientId: result.targetClientId,
      title: w.title,
      day: w.day,
      sets: w.sets,
      details: w.details,
    });
    if (ok) setAddedWorkouts((prev) => ({ ...prev, [idx]: true }));
  };

  const addDietItem = async (d, idx) => {
    if (!result?.targetClientId) return;
    const ok = await onApplyDiet({
      clientId: result.targetClientId,
      mealName: d.mealName,
      scheduledTime: d.scheduledTime,
      foodItems: d.foodItems,
      calories: d.calories,
      notes: d.notes,
    });
    if (ok) setAddedDiets((prev) => ({ ...prev, [idx]: true }));
  };

  const applyAll = async () => {
    if (!result) return;
    setBusy(true);
    try {
      for (let i = 0; i < (result.workouts || []).length; i++) {
        if (!addedWorkouts[i]) await addWorkoutItem(result.workouts[i], i);
      }
      for (let i = 0; i < (result.diets || []).length; i++) {
        if (!addedDiets[i]) await addDietItem(result.diets[i], i);
      }
      onNotify?.('All AI suggestions applied to client');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="panel">
        <PanelHeader
          title="Gemini AI Coach Assistant"
          subtitle={isClient ? 'Generate personalized workout routines and timed diet suggestions for your goal' : 'Generate personalized workout plans and timed diet meals for your clients'}
        />
        <form className="form-grid" onSubmit={generate}>
          {!isClient && (
            <label className="field">
              <span>Select client</span>
              <select
                value={clientId || clients[0]?._id || ''}
                onChange={(e) => setClientId(e.target.value)}
                required
              >
                {!clients.length && <option value="">No assigned clients</option>}
                {clients.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name} (ID {c.memberId || '—'})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className={isClient ? 'field wide' : 'field'}>
            <span>Suggestion type</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="both">Diet &amp; Workouts</option>
              <option value="diet">Diet Only</option>
              <option value="workout">Workouts Only</option>
            </select>
          </label>

          {selectedClient && (
            <div className="ai-client-meta field wide">
              <span>
                Profile: Age {selectedClient.age || '—'} · Weight {selectedClient.weight ? `${selectedClient.weight} kg` : '—'} · Goal{' '}
                {selectedClient.goalWeight ? `${selectedClient.goalWeight} kg` : '—'} · Plan {selectedClient.plan || '—'}
              </span>
            </div>
          )}

          <label className="field wide">
            <span>{isClient ? 'Your fitness goal & food preferences' : 'Coach instructions / fitness goal'}</span>
            <textarea
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g. Fat loss, vegetarian Indian diet, high protein, 45-min gym workouts"
            />
          </label>

          {error && <div className="error-banner field wide" style={{ marginBottom: 0 }}>{error}</div>}

          <div className="form-actions">
            <button className="btn-primary" disabled={busy || (!isClient && !clients.length)} type="submit">
              {busy ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
              {busy ? 'Generating with Gemini…' : 'Generate AI Suggestions'}
            </button>
          </div>
        </form>
      </div>

      {result && (
        <>
          <div className="panel ai-summary-panel">
            <div className="panel-header">
              <div>
                <h3>AI Plan for {result.client?.name}</h3>
                <p>Generated by {result.model}</p>
              </div>
              {canApply && (
                <button className="btn-primary small" disabled={busy} onClick={applyAll} type="button">
                  <Check size={14} /> Apply all
                </button>
              )}
            </div>
            <p className="ai-summary-text">{result.summary}</p>
          </div>

          {result.workouts?.length > 0 && (
            <div className="panel">
              <PanelHeader
                title="Suggested workouts"
                subtitle={canApply ? 'Tap + Add to assign directly to client' : 'Personalized workout suggestions for your routine'}
              />
              {result.workouts.map((w, idx) => (
                <div className="diet-row" key={`${w.title}-${idx}`}>
                  <div className="workout-icon"><Dumbbell size={17} /></div>
                  <div className="mini-name" style={{ flex: 1 }}>
                    <b>{w.title} · {w.day}</b>
                    <small>{w.sets} — {w.details}</small>
                  </div>
                  {canApply && (
                    <button
                      className={addedWorkouts[idx] ? 'btn-outline small' : 'btn-primary small'}
                      disabled={busy || addedWorkouts[idx]}
                      onClick={() => addWorkoutItem(w, idx)}
                      type="button"
                    >
                      {addedWorkouts[idx] ? <><Check size={14} /> Added</> : <><Plus size={14} /> Add</>}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {result.diets?.length > 0 && (
            <div className="panel">
              <PanelHeader
                title="Suggested timed diet meals"
                subtitle={canApply ? 'Tap + Set Timer to schedule client meal alerts' : 'Recommended meal timings and nutrition'}
              />
              {result.diets.map((d, idx) => (
                <div className="diet-row" key={`${d.mealName}-${idx}`}>
                  <div className="diet-time-box">
                    <Utensils size={15} />
                    <b>{formatTime12(d.scheduledTime)}</b>
                  </div>
                  <div className="mini-name" style={{ flex: 1 }}>
                    <b>{d.mealName}{d.calories ? ` · ${d.calories} kcal` : ''}</b>
                    <small>{d.foodItems}</small>
                    {d.notes && <small>Note: {d.notes}</small>}
                  </div>
                  {canApply && (
                    <button
                      className={addedDiets[idx] ? 'btn-outline small' : 'btn-primary small'}
                      disabled={busy || addedDiets[idx]}
                      onClick={() => addDietItem(d, idx)}
                      type="button"
                    >
                      {addedDiets[idx] ? <><Check size={14} /> Scheduled</> : <><Plus size={14} /> Set Timer</>}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
