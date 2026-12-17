import {strict as assert} from 'node:assert'
import {byDay,localMinute,toInstant} from '../src/journalTime.ts'

const sample=['2026-12-17T14:08:00.000Z','2026-12-16T16:00:00.000Z','2026-12-16T15:59:00.000Z']
const previous=process.env.TZ
try{
 process.env.TZ='Asia/Shanghai'
 assert.equal(localMinute(new Date(sample[0])),'2026-12-17T22:08')
 assert.equal(toInstant('2026-12-17T00:00'),sample[1])
 assert.throws(()=>toInstant('2026-02-29T10:00'))
 assert.throws(()=>toInstant(''))
 const days=byDay(sample.map(at=>({at})))
 assert.deepEqual(days.map(([day,entries])=>[day,entries.length]),[['2026-12-17',2],['2026-12-16',1]])
 assert.equal(days[0][1][0].at,sample[0])
 process.env.TZ='America/New_York'
 assert.throws(()=>toInstant('2026-03-08T02:30'))
 const repeated='2026-11-01T06:30:00.000Z'
 assert.equal(toInstant('2026-11-01T01:30',repeated),repeated)
}finally{
 if(previous===undefined)delete process.env.TZ
 else process.env.TZ=previous
}
console.log('通过 · 日志本地时间、跨日分组、非法日期与夏令时切换')
