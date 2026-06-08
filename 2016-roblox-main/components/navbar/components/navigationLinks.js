import { createUseStyles } from "react-jss";
import Link from "../../link";

const useStyles = createUseStyles({
  container: {
    alignItems: 'center',
    display: 'flex',
    marginTop: '3px',
    marginBottom: 0,
    paddingBottom: 0,
    paddingLeft: '0',
  },
  linkEntry: {
    alignItems: 'center',
    color: 'white',
    display: 'inline-flex',
    fontWeight: 400,
    marginBottom: 0,
    padding: '4px 9px',
    textAlign: 'center',
    fontSize: '16px',
    textDecoration: 'none',
    transition: 'none',
    width: 'auto',
    '&:hover': {
      color: 'white',
      background: 'rgba(25,25,25,0.1)',
      cursor: 'pointer',
      borderRadius: '4px',
      transition: 'none',
    },
  },
  navItem: {
    flex: '0 0 auto',
    marginRight: '64px',
    textAlign: 'center',
  },
  col: {
    flex: '0 0 auto',
    marginLeft: 0,
    minWidth: '445px',
  }
})

const LinkEntry = props => {
  const s = useStyles();
  return <div className={s.navItem}>
    <Link href={`/${props.url}`}>
      <a className={s.linkEntry}>
        {props.children}
      </a>
    </Link>
  </div>
}

const NavigationLinks = props => {
  const s = useStyles();
  return <div className={s.col}>
    <div className={s.container}>
      <LinkEntry url='games'>Games</LinkEntry>
      <LinkEntry url='catalog'>Catalog</LinkEntry>
      <LinkEntry url='develop'>Develop</LinkEntry>
      <LinkEntry url='robux.aspx'>ROBUX</LinkEntry>
    </div>
  </div>
}

export default NavigationLinks;
