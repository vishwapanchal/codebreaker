const path = require('path');

const extensionConfig = {
  mode: 'development',
  target: 'node',
  entry: {
    extension: './src/extension.ts'
  },
  output: {
    filename: '[name].js',
    path: path.resolve(__dirname, 'dist'),
    libraryTarget: 'commonjs'
  },
  resolve: {
    extensions: ['.ts', '.js']
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: [
          {
            loader: 'ts-loader'
          }
        ]
      }
    ]
  },
  externals: {
    vscode: 'commonjs vscode'
  },
  devtool: 'nosources-source-map'
};

const webviewConfig = {
  mode: 'development',
  target: 'web',
  entry: {
    game: './src/webview/game.ts'
  },
  output: {
    filename: '[name].js',
    path: path.resolve(__dirname, 'dist/webview')
  },
  resolve: {
    extensions: ['.ts', '.js']
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: [
          {
            loader: 'ts-loader'
          }
        ]
      }
    ]
  },
  devtool: 'inline-source-map'
};

module.exports = [extensionConfig, webviewConfig];
