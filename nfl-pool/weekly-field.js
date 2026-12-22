import {fieldRace} from './field-race.js?v=1'
import {fieldBoard} from './field-board.js?v=1'
const render=fieldBoard(document.getElementById('overallField'),document.getElementById('overallLead'),'Group')
let expiry
document.addEventListener('poolcenter:field',({detail})=>{
  clearTimeout(expiry)
  if (!detail) return render(null)
  const left=Date.parse(detail.stamp)+30000-Date.now()
  if (!(left>0)) detail.delayed=true
  const model=fieldRace(detail)
  render(model)
  if (model&&!detail.delayed) expiry=setTimeout(()=>render(fieldRace({...detail,delayed:true})),left)
})
