import { createUseStyles } from "react-jss";
import CharacterCustomizationStore from "../../../stores/characterPage";
import useButtonStyles from "../../../styles/buttonStyles";
import ActionButton from "../../actionButton";
import PlayerImage from "../../playerImage";

const useMyAvatarStyles = createUseStyles({
  header: {
    fontSize: '30px',
    fontWeight: 400,
    marginBottom: '28px',
  },
  previewWrapper: {
    minHeight: '330px',
    textAlign: 'center',
  },
  avatarImage: {
    display: 'inline-block',
    maxWidth: '300px',
    width: '100%',
  },
  viewToggle: {
    background: '#eee',
    border: '1px solid #999',
    color: '#222',
    display: 'inline-block',
    fontSize: '12px',
    lineHeight: '18px',
    margin: '8px 0 0 235px',
    padding: '0 7px',
  },
  bodyType: {
    color: '#999',
    fontSize: '16px',
    marginTop: '26px',
  },
  bodySlider: {
    alignItems: 'center',
    display: 'grid',
    gridTemplateColumns: '18px 1fr 36px',
    gap: '10px',
    maxWidth: '300px',
  },
  sliderTrack: {
    borderBottom: '1px solid #c7c7c7',
    height: '20px',
    position: 'relative',
  },
  sliderThumb: {
    background: '#eee',
    border: '1px solid #999',
    height: '18px',
    left: 0,
    position: 'absolute',
    top: '1px',
    width: '10px',
  },
  renderButtonWrapper: {
    margin: '12px 0 20px',
  },
  renderButton: {
    fontSize: '14px',
  },
  redraw: {
    fontSize: '14px',
    marginTop: '16px',
  },
});

const MyAvatar = props => {
  const s = useMyAvatarStyles();
  const characterStore = CharacterCustomizationStore.useContainer();
  const buttonStyles = useButtonStyles();

  return <div className='row'>
    <div className='col-12'>
      <h2 className={s.header}>Avatar</h2>
    </div>
    <div className={`col-12 ${s.previewWrapper}`}>
      <div className={s.avatarImage}>
        {characterStore.isRendering ? <p>Loading...</p> : <PlayerImage url={characterStore.thumbnail} id={characterStore.userId}/>}
      </div>
      <div className={s.viewToggle}>3D</div>
      <div className={s.bodyType}>Body Type</div>
      <div className={s.bodySlider}>
        <div className={s.sliderTrack}><span className={s.sliderThumb}></span></div>
        <span></span>
        <span>0%</span>
      </div>
      <div className={s.renderButtonWrapper}>
        {characterStore.isModified && <ActionButton disabled={characterStore.isRendering} label='Save Changes' className={s.renderButton + ' ' + buttonStyles.continueButton} onClick={() => {
          characterStore.requestRender(false);
        }}/>}
      </div>
    </div>
    <div className={`col-12 ${s.redraw}`}>
      <p className='mb-0'>Avatar isn't loading correctly?</p>
      <p className='mb-0'><a href='#' onClick={(e) => {
        e.preventDefault();
        characterStore.requestRender(true);
      }}>Click here to re-draw it!</a></p>
      <p className='mb-0'>Advanced</p>
    </div>
  </div>
}

export default MyAvatar;
