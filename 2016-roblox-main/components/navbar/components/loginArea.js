import React from "react";
import { createUseStyles } from "react-jss";
import LoginModalStore from "../../../stores/loginModal";
import LoginModal from "../../loginModal";
import getFlag from "../../../lib/getFlag";
import {useRouter} from "next/dist/client/router";

const useLoginAreaStyles = createUseStyles({
  text: {
    color: 'white',
    fontWeight: 400,
    fontSize: '16px',
    borderBottom: 0,
    marginTop: '2px',
    marginBottom: 0,
    textAlign: 'right',
    whiteSpace: 'nowrap',
    display: 'inline-flex',
  },
  link: {
    color: 'white',
    display: 'inline-flex',
    textDecoration: 'none',
    padding: '4px 8px',
    '&:hover': {
      color: 'white',
      background: 'rgba(25,25,25,0.1)',
      cursor: 'pointer',
      borderRadius: '4px',
    },
  },
});

const LoginArea = props => {
  const Router = useRouter();
  const s = useLoginAreaStyles();
  const loginModalStore = LoginModalStore.useContainer();

  return <div style={{ display: 'flex', gap: '74px', justifyContent: 'flex-end', width: '100%' }}>
    <p className={s.text}>
      <a className={s.link} href='/'>
        Sign Up
      </a>
    </p>
    <p className={s.text}>
      <a className={s.link} href='/login' onClick={(e) => {
        e.preventDefault();
        if (getFlag('requireLoginThroughCookie', false)) {
          if (getFlag('clientSideRenderingEnabled', false)) {
            Router.push('/login');
          }else{
            window.location.href = '/login';
          }
          return;
        }
        loginModalStore.setOpen(!loginModalStore.open);
      }}>
        Login
      </a>
    </p>
    {loginModalStore.open && <LoginModal></LoginModal>}
  </div>
}

export default LoginArea;
