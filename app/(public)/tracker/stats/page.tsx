import { redirect } from 'next/navigation'

/* Ancienne adresse du tracker : elle mène à la nouvelle page. */
export default function TrackerRedirect() {
  redirect('/tracker/tournois')
}
