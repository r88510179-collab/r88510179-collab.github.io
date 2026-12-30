// The screens under More that show what other modules know: Field Report, Rules and rulings, Alerts, Share a picture and the Survivor archive.
// A stub left by the foundation build: the screen is registered and draws nothing yet. See BUILD-NOTES.md.
import {screen} from './parts.js?v=1'

function boot(){
  screen(['report','rules','alerts','share','survivor'],(scene,view)=>{})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
