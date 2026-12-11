import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createMeeting,
  deleteMeeting,
  getMeeting,
  listMeetings,
  retryProcessing,
  startRecording,
  stopRecording,
  updateMeeting,
} from '../meetings'
import type { Meeting } from '../types'

/**
 * Hooks TanStack Query pour les réunions. Les écrans n'appellent jamais l'API
 * directement : ils utilisent ces hooks, qui gèrent cache, chargement et erreurs.
 */
export const meetingsKey = ['meetings'] as const
export const meetingKey = (id: string) => ['meetings', id] as const

export function useMeetings() {
  return useQuery({ queryKey: meetingsKey, queryFn: listMeetings })
}

/** pollWhileProcessing : redemande la réunion toutes les 1,5 s tant que l'IA la traite (écran 06). */
export function useMeeting(id: string, { pollWhileProcessing = false } = {}) {
  return useQuery({
    queryKey: meetingKey(id),
    queryFn: () => getMeeting(id),
    refetchInterval: (query) =>
      pollWhileProcessing && query.state.data?.status === 'finalizing' ? 1500 : false,
  })
}

/** Après une modification : la fiche est mise à jour tout de suite, la liste est redemandée. */
function useMeetingMutation<TInput>(mutationFn: (input: TInput) => Promise<Meeting>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (meeting) => {
      queryClient.setQueryData(meetingKey(meeting.id), meeting)
      return queryClient.invalidateQueries({ queryKey: meetingsKey, exact: true })
    },
  })
}

export function useCreateMeeting() {
  return useMeetingMutation(createMeeting)
}

export function useUpdateMeeting() {
  return useMeetingMutation(updateMeeting)
}

export function useStartRecording() {
  return useMeetingMutation(startRecording)
}

export function useStopRecording() {
  return useMeetingMutation(stopRecording)
}

export function useRetryProcessing() {
  return useMeetingMutation(retryProcessing)
}

export function useDeleteMeeting() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteMeeting,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: meetingsKey }),
  })
}
