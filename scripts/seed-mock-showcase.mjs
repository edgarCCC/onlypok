/* ─── Démonstration complète : un contenu de chaque type ──────────────────────
   Le seed (scripts/seed-mock-data.mjs) remplit le catalogue avec des coquilles :
   des formations sans programme, des vidéos payantes sans vidéo. Ce script en
   complète trois, celles du coach de démonstration ViktorMTT, pour que chaque
   interface se voie en entier quand on clique dessus :
     - une formation : 4 chapitres, 12 leçons, une vidéo par leçon, un extrait gratuit ;
     - une vidéo payante : sa vidéo, sa description, ses points forts ;
     - une offre de coaching : ses points forts et des créneaux ouverts.
   Il répare aussi les preuves de tous les coachs de démonstration : le seed les
   avait mises sur picsum.photos, que next/image refuse, et chaque fiche d'un
   coach vérifié plantait (« Bad beat »). Elles passent sur Supabase.

   Usage :     node scripts/seed-mock-showcase.mjs
               (relançable : remet les trois contenus dans le même état)
   Prérequis : node scripts/seed-mock-data.mjs a déjà tourné.
   Nettoyage : node scripts/cleanup-mock-data.mjs (supprime tout le mock ; les
               chapitres, leçons, achats et progressions partent en cascade).

   Les vidéos sont les films libres de la Blender Foundation, sur YouTube,
   intégrables. Les durées affichées sont celles de ces films. À remplacer par
   du vrai contenu.
──────────────────────────────────────────────────────────────────────────────── */
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'fs'
import { uploadMockProof } from './mock-proof-image.mjs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter(l => l.includes('=') && !l.trim().startsWith('#'))
    .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
)

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const COACH_EMAIL = 'viktor@mock.onlypok.fr'
const APP_URL = env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

/* Films libres (Blender Foundation), durée en secondes */
const FILMS = {
  bunny:    { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', seconds: 635 },
  sintel:   { url: 'https://www.youtube.com/watch?v=eRsGyueVLvQ', seconds: 888 },
  steel:    { url: 'https://www.youtube.com/watch?v=R6MlUcmOul8', seconds: 734 },
  elephant: { url: 'https://www.youtube.com/watch?v=TLkA0RELQ1g', seconds: 654 },
  spring:   { url: 'https://www.youtube.com/watch?v=WhWc3b3KhnY', seconds: 464 },
}

const FORMATION = {
  title: 'Domination MTT : du reg au requin',
  description: [
    'Tu joues des tournois, tu fais des places payées, mais les tables finales restent rares et les gros scores ne viennent pas. Cette formation reprend ton jeu dans l’ordre où un tournoi se joue : les premiers niveaux, le milieu de tournoi, la bulle, puis la table finale.',
    'Chaque chapitre part de mains réelles, jouées et commentées, puis en tire les ranges et les règles à retenir. Tu repars avec des ranges d’open par position, des repères de 3-bet et de push/fold selon ta profondeur, et une méthode pour décider à la bulle sans calculer pendant dix minutes.',
    'Elle s’adresse aux joueurs réguliers qui connaissent déjà les bases et veulent passer du joueur rentable au joueur qui gagne des tournois.',
  ].join('\n\n'),
  highlights: ['structured', 'lifetime', 'files', 'solver', 'updates', 'discord'],
  chapters: [
    { title: 'Les bases d’un jeu gagnant', lessons: [
      { title: 'Bienvenue : comment suivre la formation', film: 'spring', free: true },
      { title: 'Tes ranges d’open, position par position', film: 'bunny' },
      { title: 'Défendre ta big blind sans te faire exploiter', film: 'sintel' },
    ] },
    { title: 'Le milieu de tournoi', lessons: [
      { title: 'De 20 à 40 bb : 3-bet, call ou fold', film: 'steel' },
      { title: 'Le squeeze et le resteal', film: 'elephant' },
      { title: 'Stacks courts : le push/fold sans erreur', film: 'bunny' },
    ] },
    { title: 'La bulle et l’ICM', lessons: [
      { title: 'L’ICM en dix minutes', film: 'elephant', free: true },
      { title: 'Mettre la pression à la bulle', film: 'sintel' },
      { title: 'Survivre avec un petit tapis', film: 'spring' },
    ] },
    { title: 'La table finale', lessons: [
      { title: 'Les sauts de paliers', film: 'steel' },
      { title: 'Le jeu à trois', film: 'bunny' },
      { title: 'Le heads-up', film: 'sintel' },
    ] },
  ],
}

const VIDEO = {
  title: 'Squeeze spots en MTT : replay commenté',
  film: 'bunny',
  description: [
    'Un replay complet d’une session de tournois, arrêté à chaque spot de squeeze : un joueur open, un autre call, et la parole t’arrive.',
    'Pour chaque main, je donne la range que je squeeze, la taille que je choisis et ce que je fais quand on me 4-bet. Tu verras aussi les spots où je préfère call, et pourquoi.',
  ].join('\n\n'),
  highlights: ['hd', 'lifetime', 'exclusive'],
}

const COACHING = {
  title: 'Coaching MTT avec ViktorMTT',
  highlights: ['individual', 'handreview', 'replay', 'progress', 'solver', 'cancel'],
}

const PROFILE = {
  rooms: ['Winamax', 'PokerStars', 'Betclic'],
  advantages: ['video', 'hh', 'replay', 'solver'],
  target_players: ['regular', 'semipro'],
}

/* Créneaux hebdomadaires ouverts si le coach n'en a pas : du lundi au samedi (1 = lundi) */
const DAYS = [1, 2, 3, 4, 5, 6]
const SLOTS = ['10:00', '11:00', '14:00', '15:00', '16:00', '17:00', '18:00']

const fail = (step, error) => { throw new Error(`${step} : ${error.message}`) }

console.log('── Démonstration : un contenu de chaque type ──')

const { data: coach, error: coachError } = await admin.from('profiles').select('id, username').eq('email', COACH_EMAIL).maybeSingle()
if (coachError) fail('coach', coachError)
if (!coach) throw new Error(`Coach ${COACH_EMAIL} introuvable : lance d'abord node scripts/seed-mock-data.mjs`)

async function findContent(title, contentType) {
  const { data, error } = await admin.from('formations').select('id, title').eq('coach_id', coach.id).eq('content_type', contentType).eq('title', title).maybeSingle()
  if (error) fail(title, error)
  if (!data) throw new Error(`« ${title} » introuvable chez ${coach.username} : lance d'abord node scripts/seed-mock-data.mjs`)
  return data
}

/* 0 — Les preuves des coachs de démonstration, hébergées sur Supabase */
{
  const { data: mockProfiles, error: profilesError } = await admin.from('profiles').select('id, email').like('email', '%@mock.onlypok.fr')
  if (profilesError) fail('coachs de démonstration', profilesError)
  const slugOf = new Map(mockProfiles.map(p => [p.id, p.email.split('@')[0]]))
  const { data: proofs, error: proofsError } = await admin.from('coach_proofs').select('id, coach_id, category, url').in('coach_id', [...slugOf.keys()])
  if (proofsError) fail('preuves', proofsError)
  let moved = 0
  for (const proof of proofs) {
    if (proof.url?.includes('.supabase.co/')) continue
    const url = await uploadMockProof(admin, slugOf.get(proof.coach_id), proof.category)
    const { error } = await admin.from('coach_proofs').update({ url }).eq('id', proof.id)
    if (error) fail('preuve', error)
    moved++
  }
  console.log(`preuves    ✓ ${moved} déplacées sur Supabase, ${proofs.length} au total`)
}

/* 1 — Le coach : ce que la fiche affiche à son sujet */
{
  const { error } = await admin.from('profiles').update(PROFILE).eq('id', coach.id)
  if (error) fail('profil du coach', error)
  console.log(`coach      ✓ ${coach.username}`)
}

/* 2 — La formation : son texte, puis son programme reconstruit */
const formation = await findContent(FORMATION.title, 'formation')
{
  const seconds = FORMATION.chapters.flatMap(c => c.lessons).reduce((sum, l) => sum + FILMS[l.film].seconds, 0)
  const { error } = await admin.from('formations').update({
    description: FORMATION.description,
    highlights: FORMATION.highlights,
    modules_count: FORMATION.chapters.length,
    duration_minutes: Math.round(seconds / 60),
  }).eq('id', formation.id)
  if (error) fail('formation', error)

  /* Les leçons et les progressions partent avec leurs chapitres (ON DELETE CASCADE) */
  const { error: wipeError } = await admin.from('formation_chapters').delete().eq('formation_id', formation.id)
  if (wipeError) fail('ancien programme', wipeError)

  let lessons = 0
  for (const [ci, chapter] of FORMATION.chapters.entries()) {
    const { data: row, error: chapterError } = await admin.from('formation_chapters')
      .insert({ formation_id: formation.id, title: chapter.title, order_index: ci }).select('id').single()
    if (chapterError) fail(`chapitre ${ci + 1}`, chapterError)
    const rows = chapter.lessons.map((lesson, li) => ({
      chapter_id: row.id,
      formation_id: formation.id,
      title: lesson.title,
      video_url: FILMS[lesson.film].url,
      video_type: 'youtube',
      duration: FILMS[lesson.film].seconds,
      is_free: lesson.free === true,
      order_index: li,
    }))
    const { error: lessonError } = await admin.from('formation_lessons').insert(rows)
    if (lessonError) fail(`leçons du chapitre ${ci + 1}`, lessonError)
    lessons += rows.length
  }
  console.log(`formation  ✓ ${FORMATION.chapters.length} chapitres, ${lessons} leçons`)
}

/* 3 — La vidéo payante */
const video = await findContent(VIDEO.title, 'video')
{
  const { error } = await admin.from('formations').update({
    video_url: FILMS[VIDEO.film].url,
    description: VIDEO.description,
    highlights: VIDEO.highlights,
    duration_minutes: Math.round(FILMS[VIDEO.film].seconds / 60),
  }).eq('id', video.id)
  if (error) fail('vidéo', error)
  console.log('vidéo      ✓ lien, description, points forts')
}

/* 4 — Le coaching : ses points forts, et des créneaux s'il n'en reste aucun d'ouvert */
const coaching = await findContent(COACHING.title, 'coaching')
{
  const { error } = await admin.from('formations').update({ highlights: COACHING.highlights }).eq('id', coaching.id)
  if (error) fail('coaching', error)
  const { count, error: countError } = await admin.from('availabilities').select('*', { count: 'exact', head: true }).eq('coach_id', coach.id).eq('booked', false)
  if (countError) fail('créneaux', countError)
  if (!count) {
    const rows = DAYS.flatMap(day_of_week => SLOTS.map(slot => ({ coach_id: coach.id, day_of_week, slot, booked: false })))
    const { error: slotError } = await admin.from('availabilities').insert(rows)
    if (slotError) fail('créneaux', slotError)
    console.log(`coaching   ✓ points forts, ${rows.length} créneaux ouverts`)
  } else {
    console.log(`coaching   ✓ points forts, ${count} créneaux déjà ouverts`)
  }
}

console.log('── À ouvrir ──')
console.log(`formation : ${APP_URL}/formations/${formation.id}`)
console.log(`vidéo     : ${APP_URL}/formations/${video.id}`)
console.log(`coaching  : ${APP_URL}/formations/${coaching.id}`)
