import React, { useEffect, useState } from "react";
import MyAvatar from "../../components/characterCustomizerPage/components/avatar";
import AuthenticationStore from "../../stores/authentication";
import CharacterCustomizationStore from "../../stores/characterPage";
import Color from "./components/color";
import CurrentlyWearing from "./components/currentlyWearing";
import Wardrobe from "./components/wardrobe";
import thumbnailStore from "../../stores/thumbnailStore";
import { createUseStyles } from "react-jss";
import { getMyInfo } from "../../services/users";

const useCharacterPageStyles = createUseStyles({
  layout: {
    alignItems: 'flex-start',
  },
  leftColumn: {
    paddingRight: '34px',
  },
  rightColumn: {
    paddingLeft: '0',
  },
  '@media(max-width: 991px)': {
    leftColumn: {
      paddingRight: '12px',
    },
    rightColumn: {
      paddingLeft: '12px',
      marginTop: '24px',
    },
  },
});

const CharacterPage = props => {
  const s = useCharacterPageStyles();
  const auth = AuthenticationStore.useContainer();
  const store = CharacterCustomizationStore.useContainer();
  const thumbs = thumbnailStore.useContainer();
  const [authLoadFailed, setAuthLoadFailed] = useState(false);

  useEffect(() => {
    if (auth.userId) {
      store.setUserId(auth.userId);
      return;
    }

    let cancelled = false;
    getMyInfo().then(result => {
      if (cancelled || !result || typeof result === 'string') return;
      store.setUserId(result.id);
    }).catch(e => {
      if (!cancelled) {
        console.error('[error] CharacterPage auth fallback failed', e);
        setAuthLoadFailed(true);
      }
    });

    return () => {
      cancelled = true;
    }
  }, [auth.userId]);

  useEffect(() => {
    if (!store.userId || !store.thumbnail)
      return;
    thumbs.removeUserThumbnail(store.userId);
  }, [store.thumbnail, store.userId]);

  if (!store.userId) {
    return <div className='row'>
      <div className='col-12'>
        <p>{authLoadFailed ? 'Could not load avatar. Please refresh or log in again.' : 'Loading avatar...'}</p>
      </div>
    </div>
  }
  return <div className={`row ${s.layout}`}>
    <div className={`col-12 col-lg-4 ${s.leftColumn}`}>
      <MyAvatar/>
      <Color/>
    </div>
    <div className={`col-12 col-lg-8 ${s.rightColumn}`}>
      <Wardrobe/>
      <CurrentlyWearing/>
    </div>
  </div>
}

export default CharacterPage;
