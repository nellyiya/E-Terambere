import { api } from '../lib/api'

export interface ProjectLaborCategory {
  id: number
  name: string
  daily_wage: number
  is_active: boolean
  is_used: boolean
}

export interface ProjectLaborCategoryInput {
  name: string
  daily_wage: number
  is_active: boolean
}

export const getProjectLaborCategories = async (
  code: string,
): Promise<ProjectLaborCategory[]> =>
  (await api.get(`/projects/${code}/labor-rates`)).data

export const createProjectLaborCategory = async (
  code: string,
  data: ProjectLaborCategoryInput,
) =>
  (await api.post(`/projects/${code}/labor-rates`, data)).data as ProjectLaborCategory

export const updateProjectLaborCategory = async (
  code: string,
  categoryId: number,
  data: ProjectLaborCategoryInput,
) =>
  (await api.put(`/projects/${code}/labor-rates/${categoryId}`, data)).data as ProjectLaborCategory

export const deleteProjectLaborCategory = async (
  code: string,
  categoryId: number,
) =>
  api.delete(`/projects/${code}/labor-rates/${categoryId}`)
