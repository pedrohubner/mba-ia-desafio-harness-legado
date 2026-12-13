// Único lugar do front que lê import.meta.env (gate G5). scripts/up.sh grava VITE_API_URL em
// web/.env.local com a API desta cópia; sem ele, cai no endereço padrão da primeira cópia.
export const API_URL: string = import.meta.env.VITE_API_URL || 'http://localhost:4000'
