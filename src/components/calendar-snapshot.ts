'use client';
import {useCallback,useEffect,useState} from 'react';
import type {CalendarResponse} from '@/lib/calendar';

export function useCalendarSnapshot(enabled:boolean){
  const [data,setData]=useState<CalendarResponse|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const reload=useCallback(async(signal?:AbortSignal)=>{setLoading(true);try{const response=await fetch('/api/calendar',{credentials:'same-origin',cache:'no-store',signal});if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))throw new Error();const next=await response.json();if(typeof next.revision!=='number'||!Object.hasOwn(next,'snapshot'))throw new Error();if(!signal?.aborted){setData(next);setError('');}}catch{if(!signal?.aborted)setError('반영한 일정을 불러오지 못했어요. 이전 표시가 있으면 마지막 반영본입니다.');}finally{if(!signal?.aborted)setLoading(false);}},[]);
  useEffect(()=>{if(!enabled)return;const controller=new AbortController();void reload(controller.signal);return()=>controller.abort();},[enabled,reload]);
  return {data,loading,error,reload:()=>{void reload();}};
}
