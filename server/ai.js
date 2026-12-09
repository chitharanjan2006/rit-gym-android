const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    workouts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          day: { type: 'STRING' },
          sets: { type: 'STRING' },
          details: { type: 'STRING' },
        },
        required: ['title', 'day', 'sets', 'details'],
      },
    },
    diets: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          mealName: { type: 'STRING' },
          scheduledTime: { type: 'STRING' },
          foodItems: { type: 'STRING' },
          calories: { type: 'INTEGER' },
          notes: { type: 'STRING' },
        },
        required: ['mealName', 'scheduledTime', 'foodItems'],
      },
    },
  },
  required: ['summary', 'workouts', 'diets'],
};

const VALID_DAYS = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);

export async function generateGeminiSuggestions({ client, existingWorkouts = [], existingDiets = [], type = 'both', goal = '' }) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured in server .env');
    err.statusCode = 503;
    throw err;
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const prompt = [
    'You are an expert certified gym coach and sports nutritionist.',
    `Generate practical, safe ${type === 'both' ? 'workout and diet' : type} suggestions for this gym client:`,
    `- Name: ${client.name}`,
    `- Age: ${client.age ?? 'Not provided'}`,
    `- Current weight (kg): ${client.weight ?? 'Not provided'}`,
    `- Goal weight (kg): ${client.goalWeight ?? 'Not provided'}`,
    `- Membership plan: ${client.plan || 'Standard'}`,
    `- Trainer focus/notes: ${goal || 'Balanced strength, conditioning, and nutrition'}`,
    `- Existing workouts: ${existingWorkouts.map((w) => `${w.day}: ${w.title}`).join('; ') || 'None'}`,
    `- Existing diet meals: ${existingDiets.map((d) => `${d.scheduledTime} ${d.mealName}`).join('; ') || 'None'}`,
    '',
    'Rules:',
    '- Return JSON strictly matching the schema.',
    '- For workouts: include 2-3 specific plans if requested (or empty array if type is "diet"). Day must be Monday..Sunday.',
    '- For diets: include 3-4 timed meals if requested (or empty array if type is "workout"). scheduledTime MUST be 24-hour HH:mm format (e.g., "07:30", "13:00", "19:30").',
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.error?.message || `Gemini API request failed (${response.status})`;
    const err = new Error(msg);
    err.statusCode = response.status === 401 || response.status === 403 ? 502 : 502;
    throw err;
  }

  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    const err = new Error('Gemini returned an empty response');
    err.statusCode = 502;
    throw err;
  }

  const parsed = JSON.parse(rawText);
  const workouts = Array.isArray(parsed.workouts)
    ? parsed.workouts
        .filter((w) => w?.title)
        .map((w) => ({
          title: String(w.title).trim(),
          day: VALID_DAYS.has(w.day) ? w.day : 'Monday',
          sets: String(w.sets || '3 sets × 12 reps').trim(),
          details: String(w.details || '').trim(),
        }))
    : [];

  const diets = Array.isArray(parsed.diets)
    ? parsed.diets
        .filter((d) => d?.mealName && d?.foodItems)
        .map((d) => ({
          mealName: String(d.mealName).trim(),
          scheduledTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(d.scheduledTime || '')) ? String(d.scheduledTime) : '08:00',
          foodItems: String(d.foodItems).trim(),
          calories: Number.isFinite(Number(d.calories)) && Number(d.calories) > 0 ? Math.round(Number(d.calories)) : undefined,
          notes: String(d.notes || '').trim(),
        }))
    : [];

  return {
    model,
    summary: String(parsed.summary || '').trim(),
    workouts: type === 'diet' ? [] : workouts,
    diets: type === 'workout' ? [] : diets,
  };
}
