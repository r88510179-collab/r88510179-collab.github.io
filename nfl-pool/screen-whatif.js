// What if: one switch for each game still open, and where your four would land.
// A stub left by the foundation build: the screen is registered and draws nothing yet. See BUILD-NOTES.md.
import {screen} from './parts.js?v=1'

function boot(){
  screen('whatif',(scene,view)=>{})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
