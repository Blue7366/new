import React from "react";
import { createUseStyles } from "react-jss";
import CharacterPage from "../../components/characterCustomizerPage";
import CharacterCustomizationStore from "../../stores/characterPage";

const useCharacterPageStyles = createUseStyles({
  header: {
    fontWeight: 400,
    marginBottom: '22px',
    marginTop: 0,
    fontSize: '30px',
  },
  characterContainer: {
    background: '#fff',
    padding: '16px 0 30px',
    overflow: 'hidden',
  },
  page: {
    maxWidth: '1180px',
  },
});

const MyCharacterPage = props => {
  const s = useCharacterPageStyles();
  return <div className={`container ${s.page}`}>
    <div className={s.characterContainer}>
      <div className='row'>
        <div className='col-12'>
          <h1 className={s.header}>Character Customizer</h1>
        </div>
      </div>
      <CharacterCustomizationStore.Provider>
        <CharacterPage/>
      </CharacterCustomizationStore.Provider>
    </div>
  </div>
}

export default MyCharacterPage;
