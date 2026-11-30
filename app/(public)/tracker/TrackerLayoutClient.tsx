'use client'
import RoleHeader from '@/components/layout/RoleHeader'
import { TrackerProvider } from './_parts/TrackerData'
import TrackerFrame from './_parts/TrackerFrame'

/* Les données du tracker sont chargées une fois ici : passer d'un onglet à l'autre ne recharge rien. */
export default function TrackerLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <>
      <RoleHeader />
      <TrackerProvider>
        <TrackerFrame>{children}</TrackerFrame>
      </TrackerProvider>
    </>
  )
}
