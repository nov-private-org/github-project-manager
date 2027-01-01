import { Link } from 'react-router';
import { ControlOutlined } from '@ant-design/icons';
import './ModelNav.css';

export default function ModelNav(){
  return <nav className="model-nav" aria-label="底部导航">
    <Link to="/admin/models?view=history"><ControlOutlined/>模型管理</Link>
    <Link to="/admin/models?view=history&tab=inbox">飞书转化</Link>
    <Link to="/admin/vt?view=history">VT 用量</Link>
  </nav>;
}
