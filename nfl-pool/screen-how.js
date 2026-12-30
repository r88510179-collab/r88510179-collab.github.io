// How it works, in plain answers, and the short tour the first time the app is opened.
// A stub left by the foundation build: the screen is registered and draws nothing yet. See BUILD-NOTES.md.
import {screen} from './parts.js?v=1'

function boot(){
  screen('how',(scene,view)=>{})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
