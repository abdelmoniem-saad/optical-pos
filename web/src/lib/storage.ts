import { backend } from '@backend'

export const {
  uploadPrescriptionImage, prescriptionImageUrl, uploadOrderImage, removeOrderImage, findOrderImages,
} = backend.storage
