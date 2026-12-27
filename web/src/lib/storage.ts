import { backend } from '@backend'

export const {
  uploadPrescriptionImage, readPhoto, uploadOrderImage, removeOrderImage, findOrderImages,
} = backend.storage
