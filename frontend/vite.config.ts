import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { productionOrigin } from './src/origin.js'

export default defineConfig(({command,mode})=>{
  const env=loadEnv(mode,process.cwd(),'VITE_');
  const origin=command==='build' ? productionOrigin(env.VITE_API_BASE_URL) : env.VITE_API_BASE_URL || 'http://127.0.0.1:3000';
  return {plugins:[react()],define:{'import.meta.env.VITE_API_BASE_URL':JSON.stringify(origin)}};
})
