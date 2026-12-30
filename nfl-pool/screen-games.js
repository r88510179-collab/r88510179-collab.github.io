// Games: what is on now, what is final and what is to come, with who of your four needs which side.
// A stub left by the foundation build: the screen is registered and draws nothing yet. See BUILD-NOTES.md.
import {screen} from './parts.js?v=1'

function boot(){
  screen('games',(scene,view)=>{})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
