import { api } from '../lib/api'

export interface WageCategory {
  id: number
  name: string
  daily_wage: number
  is_active: boolean
}

export interface WageCategoryInput {
  name: string
  daily_wage: number
  is_active: boolean
}

export const getWageCategories = async (): Promise<WageCategory[]> =>
  (await api.get('/wage-categories')).data

export const createWageCategory = async (data: WageCategoryInput) =>
  (await api.post('/wage-categories', data)).data as WageCategory

export const updateWageCategory = async (id: number, data: WageCategoryInput) =>
  (await api.put(`/wage-categories/${id}`, data)).data as WageCategory
